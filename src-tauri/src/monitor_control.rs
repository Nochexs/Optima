// Yerel monitör kontrol modülü: Win32 DDC/CI (dxva2.dll) ve yazılımsal gamma ramp (GDI)
// Antivirüs yanlış uyarılarını önlemek için PowerShell çağrısı içermez.
use serde::Serialize;

/// Tek bir monitör ayarının mevcut, minimum ve maksimum aralığı
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorControlRange {
    pub current: u32,
    pub min: u32,
    pub max: u32,
}

/// Bağlı tek bir monitörün DDC/CI üzerinden okunan tüm kontrol edilebilir özellikleri
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorControlState {
    pub index: usize,
    pub name: String,
    pub supported: bool,
    pub brightness: Option<MonitorControlRange>,
    pub contrast: Option<MonitorControlRange>,
    pub sharpness: Option<MonitorControlRange>,
    pub volume: Option<MonitorControlRange>,
    pub color_preset: Option<u32>,
    pub input_source: Option<u32>,
    pub power_mode: Option<u32>,
}

/// VCP özellik adını standart MCCS koduna eşler (güvenli beyaz liste)
fn vcp_code_for_feature(feature: &str) -> Option<u8> {
    match feature {
        "brightness" => Some(0x10),
        "contrast" => Some(0x12),
        "colorPreset" => Some(0x14),
        "inputSource" => Some(0x60),
        "volume" => Some(0x62),
        "sharpness" => Some(0x87),
        "powerMode" => Some(0xD6),
        _ => None,
    }
}

/// Renk önayarı, giriş kaynağı ve güç modu için izin verilen değerleri doğrular
fn is_valid_feature_value(feature: &str, value: u32) -> bool {
    match feature {
        "brightness" | "contrast" | "sharpness" | "volume" => value <= 100,
        "colorPreset" => matches!(value, 1 | 2 | 4 | 5 | 6 | 8 | 11),
        "inputSource" => matches!(value, 1 | 3 | 15 | 16 | 17 | 18 | 27),
        "powerMode" => matches!(value, 1 | 4),
        _ => false,
    }
}

/// Yazılımsal parlaklık (0.50..=1.15) ve sıcaklık/mavi ışık filtresi (0.0..=1.0) için
/// Windows SetDeviceGammaRamp doğrulamasından geçen 3x256 (R, G, B) GDI gamma ramp tablosu üretir
#[cfg(any(target_os = "windows", test))]
fn compute_gamma_ramp(brightness: f32, warmth: f32) -> [u16; 768] {
    // Windows GDI, parlaklık ~0.50 altına düştüğünde rampayı "okunaksız" sayıp reddedebilir
    let b = brightness.clamp(0.50, 1.15);
    let w = warmth.clamp(0.0, 1.0);

    // Sıcaklık arttıkça kırmızı korunur, yeşil hafif, mavi belirgin kısılır
    let r_scale = b;
    let g_scale = b * (1.0 - w * 0.18);
    let b_scale = b * (1.0 - w * 0.42);

    let mut ramp = [0u16; 768];
    for i in 0..256 {
        let norm = (i as f32) / 255.0;
        let r = (norm * r_scale).clamp(0.0, 1.0);
        let g = (norm * g_scale).clamp(0.0, 1.0);
        let bl = (norm * b_scale).clamp(0.0, 1.0);

        ramp[i] = (r * 65535.0).round() as u16;
        ramp[256 + i] = (g * 65535.0).round() as u16;
        ramp[512 + i] = (bl * 65535.0).round() as u16;
    }
    ramp
}

#[cfg(target_os = "windows")]
mod win_ddc {
    use super::{is_valid_feature_value, vcp_code_for_feature, MonitorControlRange, MonitorControlState};
    use std::ffi::c_void;
    use windows_sys::Win32::Foundation::{BOOL, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Gdi::{EnumDisplayMonitors, HDC, HMONITOR};

    #[repr(C)]
    #[derive(Clone, Copy)]
    pub(super) struct PhysicalMonitor {
        pub handle: *mut c_void,
        pub description: [u16; 128],
    }

    #[link(name = "dxva2")]
    extern "system" {
        fn GetNumberOfPhysicalMonitorsFromHMONITOR(
            h_monitor: HMONITOR,
            pdw_number_of_physical_monitors: *mut u32,
        ) -> BOOL;
        fn GetPhysicalMonitorsFromHMONITOR(
            h_monitor: HMONITOR,
            dw_physical_monitor_array_size: u32,
            p_physical_monitor_array: *mut PhysicalMonitor,
        ) -> BOOL;
        fn DestroyPhysicalMonitors(
            dw_physical_monitor_array_size: u32,
            p_physical_monitor_array: *const PhysicalMonitor,
        ) -> BOOL;
        fn GetMonitorBrightness(
            h_monitor: *mut c_void,
            pdw_minimum_brightness: *mut u32,
            pdw_current_brightness: *mut u32,
            pdw_maximum_brightness: *mut u32,
        ) -> BOOL;
        fn SetMonitorBrightness(h_monitor: *mut c_void, dw_new_brightness: u32) -> BOOL;
        fn GetMonitorContrast(
            h_monitor: *mut c_void,
            pdw_minimum_contrast: *mut u32,
            pdw_current_contrast: *mut u32,
            pdw_maximum_contrast: *mut u32,
        ) -> BOOL;
        fn SetMonitorContrast(h_monitor: *mut c_void, dw_new_contrast: u32) -> BOOL;
        fn GetVCPFeatureAndVCPFeatureReply(
            h_monitor: *mut c_void,
            b_vcp_code: u8,
            pvct: *mut u32,
            pdw_current_value: *mut u32,
            pdw_maximum_value: *mut u32,
        ) -> BOOL;
        fn SetVCPFeature(h_monitor: *mut c_void, b_vcp_code: u8, dw_new_value: u32) -> BOOL;
    }

    /// Fiziksel monitör handle dizisini kapsam sonunda güvenle serbest bırakan RAII koruyucusu
    struct PhysicalMonitorList(Vec<PhysicalMonitor>);

    impl Drop for PhysicalMonitorList {
        fn drop(&mut self) {
            if !self.0.is_empty() {
                unsafe {
                    let _ = DestroyPhysicalMonitors(self.0.len() as u32, self.0.as_ptr());
                }
            }
        }
    }

    unsafe extern "system" fn collect_hmonitors_cb(
        h_monitor: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let list = &mut *(data as *mut Vec<HMONITOR>);
        list.push(h_monitor);
        1
    }

    /// HMONITOR için gerçek EDID marka/model adını ve Win32 cihaz adını (\\.\DISPLAY1) çözer
    fn resolve_monitor_names(hm: HMONITOR) -> (Option<String>, Option<String>) {
        use windows_sys::Win32::Graphics::Gdi::{
            EnumDisplayDevicesW, GetMonitorInfoW, DISPLAY_DEVICEW, MONITORINFOEXW,
        };

        let mut mi: MONITORINFOEXW = unsafe { std::mem::zeroed() };
        mi.monitorInfo.cbSize = std::mem::size_of::<MONITORINFOEXW>() as u32;
        if unsafe { GetMonitorInfoW(hm, &mut mi as *mut _ as *mut _) } == 0 {
            return (None, None);
        }

        let dev_end = mi
            .szDevice
            .iter()
            .position(|&c| c == 0)
            .unwrap_or(mi.szDevice.len());
        let dev_name = String::from_utf16_lossy(&mi.szDevice[..dev_end])
            .trim()
            .to_string();

        let mut mon_dev: DISPLAY_DEVICEW = unsafe { std::mem::zeroed() };
        mon_dev.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
        let edid_name = if unsafe {
            EnumDisplayDevicesW(mi.szDevice.as_ptr(), 0, &mut mon_dev, 0)
        } != 0
        {
            let id_end = mon_dev
                .DeviceID
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(mon_dev.DeviceID.len());
            let device_id = String::from_utf16_lossy(&mon_dev.DeviceID[..id_end]);
            crate::hardware::lookup_edid_meta_for_device_id(&device_id).and_then(|m| m.name)
        } else {
            None
        };

        (
            if dev_name.is_empty() {
                None
            } else {
                Some(dev_name)
            },
            edid_name,
        )
    }

    fn enumerate_physical_monitors() -> (PhysicalMonitorList, Vec<(Option<String>, Option<String>)>)
    {
        let mut hmonitors: Vec<HMONITOR> = Vec::new();
        unsafe {
            let _ = EnumDisplayMonitors(
                std::ptr::null_mut(),
                std::ptr::null(),
                Some(collect_hmonitors_cb),
                &mut hmonitors as *mut _ as LPARAM,
            );
        }

        let mut all = Vec::new();
        let mut meta = Vec::new();
        for hm in hmonitors {
            let names = resolve_monitor_names(hm);
            let mut count: u32 = 0;
            if unsafe { GetNumberOfPhysicalMonitorsFromHMONITOR(hm, &mut count) } == 0 || count == 0 {
                continue;
            }
            let mut buf = vec![
                PhysicalMonitor {
                    handle: std::ptr::null_mut(),
                    description: [0u16; 128],
                };
                count as usize
            ];
            if unsafe { GetPhysicalMonitorsFromHMONITOR(hm, count, buf.as_mut_ptr()) } != 0 {
                for pm in buf {
                    all.push(pm);
                    meta.push(names.clone());
                }
            }
        }

        (PhysicalMonitorList(all), meta)
    }

    fn decode_description(desc: &[u16; 128], index: usize) -> String {
        let end = desc.iter().position(|&c| c == 0).unwrap_or(desc.len());
        let text = String::from_utf16_lossy(&desc[..end]).trim().to_string();
        if text.is_empty() {
            format!("Display {}", index + 1)
        } else {
            text
        }
    }

    fn read_vcp(handle: *mut c_void, code: u8) -> Option<(u32, u32)> {
        let mut vct: u32 = 0;
        let mut current: u32 = 0;
        let mut max: u32 = 0;
        let ok = unsafe {
            GetVCPFeatureAndVCPFeatureReply(handle, code, &mut vct, &mut current, &mut max)
        };
        if ok != 0 {
            Some((current, max))
        } else {
            None
        }
    }

    fn read_brightness(handle: *mut c_void) -> Option<MonitorControlRange> {
        let (mut min, mut cur, mut max) = (0u32, 0u32, 0u32);
        if unsafe { GetMonitorBrightness(handle, &mut min, &mut cur, &mut max) } != 0 && max > min {
            return Some(MonitorControlRange {
                current: cur,
                min,
                max,
            });
        }
        let (cur, max) = read_vcp(handle, 0x10)?;
        if max == 0 {
            return None;
        }
        Some(MonitorControlRange {
            current: cur.min(max),
            min: 0,
            max,
        })
    }

    fn read_contrast(handle: *mut c_void) -> Option<MonitorControlRange> {
        let (mut min, mut cur, mut max) = (0u32, 0u32, 0u32);
        if unsafe { GetMonitorContrast(handle, &mut min, &mut cur, &mut max) } != 0 && max > min {
            return Some(MonitorControlRange {
                current: cur,
                min,
                max,
            });
        }
        let (cur, max) = read_vcp(handle, 0x12)?;
        if max == 0 {
            return None;
        }
        Some(MonitorControlRange {
            current: cur.min(max),
            min: 0,
            max,
        })
    }

    fn read_vcp_range(handle: *mut c_void, code: u8) -> Option<MonitorControlRange> {
        let (cur, max) = read_vcp(handle, code)?;
        if max == 0 {
            return None;
        }
        Some(MonitorControlRange {
            current: cur.min(max),
            min: 0,
            max,
        })
    }

    pub(super) fn get_all() -> Vec<MonitorControlState> {
        let (list, meta) = enumerate_physical_monitors();
        let mut results = Vec::with_capacity(list.0.len());

        for (index, pm) in list.0.iter().enumerate() {
            let edid_name = meta.get(index).and_then(|(_, e)| e.clone());
            let name = edid_name.unwrap_or_else(|| decode_description(&pm.description, index));
            let brightness = read_brightness(pm.handle);
            let contrast = read_contrast(pm.handle);
            let sharpness = read_vcp_range(pm.handle, 0x87);
            let volume = read_vcp_range(pm.handle, 0x62);
            let color_preset = read_vcp(pm.handle, 0x14).map(|(cur, _)| cur);
            let input_source = read_vcp(pm.handle, 0x60).map(|(cur, _)| cur);
            let power_mode = read_vcp(pm.handle, 0xD6).map(|(cur, _)| cur);

            let supported = brightness.is_some()
                || contrast.is_some()
                || sharpness.is_some()
                || volume.is_some()
                || color_preset.is_some()
                || input_source.is_some()
                || power_mode.is_some();

            results.push(MonitorControlState {
                index,
                name,
                supported,
                brightness,
                contrast,
                sharpness,
                volume,
                color_preset,
                input_source,
                power_mode,
            });
        }

        results
    }

    pub(super) fn set_value(monitor_index: usize, feature: &str, value: u32) -> Result<(), String> {
        let Some(code) = vcp_code_for_feature(feature) else {
            return Err("Desteklenmeyen monitör özelliği.".to_string());
        };
        if !is_valid_feature_value(feature, value) {
            return Err("Geçersiz monitör ayar değeri.".to_string());
        }

        let (list, _) = enumerate_physical_monitors();
        let Some(pm) = list.0.get(monitor_index) else {
            return Err("Seçilen monitör bulunamadı.".to_string());
        };

        let ok = unsafe {
            match feature {
                "brightness" => {
                    if SetMonitorBrightness(pm.handle, value) != 0 {
                        true
                    } else {
                        SetVCPFeature(pm.handle, code, value) != 0
                    }
                }
                "contrast" => {
                    if SetMonitorContrast(pm.handle, value) != 0 {
                        true
                    } else {
                        SetVCPFeature(pm.handle, code, value) != 0
                    }
                }
                _ => SetVCPFeature(pm.handle, code, value) != 0,
            }
        };

        if ok {
            Ok(())
        } else {
            Err("Monitör bu DDC/CI ayarını kabul etmedi.".to_string())
        }
    }

    pub(super) fn apply_software_gamma(
        monitor_index: usize,
        brightness: f32,
        warmth: f32,
    ) -> Result<(), String> {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Graphics::Gdi::{CreateDCW, DeleteDC};

        extern "system" {
            fn SetDeviceGammaRamp(hdc: HDC, lp_ramp: *const c_void) -> BOOL;
        }

        let ramp = super::compute_gamma_ramp(brightness, warmth);
        let (_, meta) = enumerate_physical_monitors();
        let Some((Some(dev_name), _)) = meta.get(monitor_index) else {
            return Err("Seçilen monitör bulunamadı.".to_string());
        };

        let driver: Vec<u16> = OsStr::new("DISPLAY")
            .encode_wide()
            .chain(Some(0))
            .collect();
        let device: Vec<u16> = OsStr::new(dev_name)
            .encode_wide()
            .chain(Some(0))
            .collect();

        unsafe {
            let hdc = CreateDCW(
                driver.as_ptr(),
                device.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
            );
            if hdc.is_null() {
                return Err("Seçilen monitörün ekran bağlamı alınamadı.".to_string());
            }
            let ok = SetDeviceGammaRamp(hdc, ramp.as_ptr() as *const c_void);
            let _ = DeleteDC(hdc);
            if ok == 0 {
                return Err(
                    "Windows/GPU sürücüsü yazılımsal gamma değişimini reddetti (Gece Işığı veya HDR açık olabilir)."
                        .to_string(),
                );
            }
        }
        Ok(())
    }
}

/// Bağlı fiziksel monitörlerin DDC/CI özelliklerini okur
#[tauri::command]
pub fn get_monitor_controls() -> Vec<MonitorControlState> {
    #[cfg(target_os = "windows")]
    {
        win_ddc::get_all()
    }
    #[cfg(not(target_os = "windows"))]
    {
        Vec::new()
    }
}

/// Seçili monitörün DDC/CI özelliğini günceller
#[tauri::command]
pub fn set_monitor_vcp_value(
    monitor_index: usize,
    feature: String,
    value: u32,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        win_ddc::set_value(monitor_index, &feature, value)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (monitor_index, feature, value);
        Err("DDC/CI kontrolü yalnızca Windows üzerinde desteklenir.".to_string())
    }
}

/// Seçilen monitöre yazılımsal parlaklık ve renk sıcaklığı (mavi ışık filtresi) uygular
#[tauri::command]
pub fn set_monitor_software_gamma(
    monitor_index: usize,
    brightness: f32,
    warmth: f32,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        win_ddc::apply_software_gamma(monitor_index, brightness, warmth)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (monitor_index, brightness, warmth);
        Err("Yazılımsal gamma kontrolü yalnızca Windows üzerinde desteklenir.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_vcp_features_and_values() {
        assert_eq!(vcp_code_for_feature("brightness"), Some(0x10));
        assert_eq!(vcp_code_for_feature("contrast"), Some(0x12));
        assert_eq!(vcp_code_for_feature("colorPreset"), Some(0x14));
        assert_eq!(vcp_code_for_feature("inputSource"), Some(0x60));
        assert_eq!(vcp_code_for_feature("volume"), Some(0x62));
        assert_eq!(vcp_code_for_feature("sharpness"), Some(0x87));
        assert_eq!(vcp_code_for_feature("powerMode"), Some(0xD6));
        assert_eq!(vcp_code_for_feature("unknown"), None);

        assert!(is_valid_feature_value("brightness", 75));
        assert!(!is_valid_feature_value("brightness", 150));
        assert!(is_valid_feature_value("colorPreset", 5));
        assert!(!is_valid_feature_value("colorPreset", 99));
        assert!(is_valid_feature_value("inputSource", 17));
        assert!(is_valid_feature_value("powerMode", 1));
        assert!(!is_valid_feature_value("powerMode", 9));
    }

    #[test]
    fn computes_neutral_and_warm_gamma_ramps() {
        let neutral = compute_gamma_ramp(1.0, 0.0);
        assert_eq!(neutral[0], 0);
        assert_eq!(neutral[255], 65535);
        assert_eq!(neutral[256 + 255], 65535);
        assert_eq!(neutral[512 + 255], 65535);

        let warm = compute_gamma_ramp(0.8, 1.0);
        assert!(warm[255] > warm[256 + 255]);
        assert!(warm[256 + 255] > warm[512 + 255]);
    }
}
