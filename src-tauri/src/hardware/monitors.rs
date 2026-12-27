// Win32 EnumDisplayDevicesW + EnumDisplaySettingsW + EDID ile monitör bilgileri okuma
use super::types::MonitorInfo;

/// 3 harfli PNP üretici kodunu okunabilir marka adına dönüştürür
#[cfg(target_os = "windows")]
fn manufacturer_name_from_pnp(code: &str) -> &str {
    match code {
        "ACR" => "Acer",
        "ACI" | "AUS" => "ASUS",
        "AOC" => "AOC",
        "BNQ" | "ZOW" => "BenQ",
        "COR" => "Corsair",
        "DEL" => "Dell",
        "GBT" => "Gigabyte",
        "GSM" | "LGD" => "LG",
        "HKC" => "HKC",
        "HPN" | "HWP" => "HP",
        "IVM" => "iiyama",
        "KTC" => "KTC",
        "LEN" => "Lenovo",
        "MEI" => "Panasonic",
        "MSI" => "MSI",
        "NEC" => "NEC",
        "PHL" => "Philips",
        "SAM" => "Samsung",
        "SNY" => "Sony",
        "VSC" => "ViewSonic",
        "XMI" => "Xiaomi",
        _ => code,
    }
}

/// EDID'den çıkarılan temel monitör bilgileri
#[cfg(target_os = "windows")]
pub(crate) struct EdidMonitorMeta {
    pub(crate) name: Option<String>,
    pub(crate) size_inch: Option<f32>,
}

/// 128 byte EDID verisinden üretici, model adı ve fiziksel ekran boyutunu (inç) çıkarır
#[cfg(target_os = "windows")]
fn parse_edid_monitor_meta(edid: &[u8]) -> EdidMonitorMeta {
    if edid.len() < 128 {
        return EdidMonitorMeta {
            name: None,
            size_inch: None,
        };
    }

    // Fiziksel boyut: byte 21 = genişlik (cm), byte 22 = yükseklik (cm)
    let w_cm = edid[21] as f32;
    let h_cm = edid[22] as f32;
    let size_inch = if w_cm >= 10.0 && h_cm >= 10.0 {
        let diag_in = (w_cm * w_cm + h_cm * h_cm).sqrt() / 2.54;
        Some((diag_in * 10.0).round() / 10.0)
    } else {
        None
    };

    // Üretici kodu: byte 8-9 içinde 5'er bitlik 3 harf (A=1 .. Z=26)
    let raw = u16::from_be_bytes([edid[8], edid[9]]);
    let c1 = (((raw >> 10) & 0x1F) as u8).saturating_add(b'A' - 1);
    let c2 = (((raw >> 5) & 0x1F) as u8).saturating_add(b'A' - 1);
    let c3 = ((raw & 0x1F) as u8).saturating_add(b'A' - 1);
    let pnp = if c1.is_ascii_uppercase() && c2.is_ascii_uppercase() && c3.is_ascii_uppercase() {
        String::from_utf8(vec![c1, c2, c3]).unwrap_or_default()
    } else {
        String::new()
    };
    let brand = if !pnp.is_empty() {
        manufacturer_name_from_pnp(&pnp)
    } else {
        ""
    };

    // 4 adet 18 byte descriptor bloğunda 0xFC (Monitor Name) etiketini ara
    let mut model = String::new();
    for offset in [54usize, 72, 90, 108] {
        let block = &edid[offset..offset + 18];
        if block[0] == 0 && block[1] == 0 && block[2] == 0 && block[3] == 0xFC {
            let text: String = block[5..18]
                .iter()
                .take_while(|&&b| b != 0x0A && b != 0x00)
                .filter(|&&b| (0x20..=0x7E).contains(&b))
                .map(|&b| b as char)
                .collect();
            let trimmed = text.trim();
            if !trimmed.is_empty() {
                model = trimmed.to_string();
                break;
            }
        }
    }

    let name = if model.is_empty() && brand.is_empty() {
        None
    } else if model.is_empty() {
        Some(brand.to_string())
    } else if brand.is_empty() {
        Some(model)
    } else if model.to_lowercase().contains(&brand.to_lowercase()) {
        Some(model)
    } else {
        Some(format!("{brand} {model}"))
    };

    EdidMonitorMeta { name, size_inch }
}

/// Windows Kayıt Defteri'nden (winreg) DISPLAY\...\EDID okuyarak monitör adı ve inç boyutunu bulur
#[cfg(target_os = "windows")]
pub(crate) fn lookup_edid_meta_for_device_id(device_id: &str) -> Option<EdidMonitorMeta> {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    // device_id örneği: MONITOR\ACR079D\{4d36e96e-e325-11ce-bfc1-08002be10318}\0001
    let mut parts = device_id.split('\\');
    let _prefix = parts.next()?;
    let hw_id = parts.next()?;
    if hw_id.is_empty() {
        return None;
    }

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let key_path = format!(r"SYSTEM\CurrentControlSet\Enum\DISPLAY\{hw_id}");
    let model_key = hklm.open_subkey(key_path).ok()?;

    for instance_name in model_key.enum_keys().flatten() {
        let params_path = format!(r"{instance_name}\Device Parameters");
        if let Ok(params_key) = model_key.open_subkey(params_path) {
            if let Ok(raw_val) = params_key.get_raw_value("EDID") {
                let meta = parse_edid_monitor_meta(&raw_val.bytes);
                if meta.name.is_some() || meta.size_inch.is_some() {
                    return Some(meta);
                }
            }
        }
    }

    None
}

/// Bağlı monitörleri (gerçek model, çözünürlük, Hz, inç) okur
#[cfg(target_os = "windows")]
pub(super) fn collect_monitors() -> Vec<MonitorInfo> {
    use windows_sys::Win32::Graphics::Gdi::{
        EnumDisplayDevicesW, EnumDisplaySettingsW, DEVMODEW, DISPLAY_DEVICEW,
        DISPLAY_DEVICE_ATTACHED_TO_DESKTOP, DISPLAY_DEVICE_PRIMARY_DEVICE,
        ENUM_CURRENT_SETTINGS,
    };

    fn from_wide(buf: &[u16]) -> String {
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..end]).trim().to_string()
    }

    let mut monitors = Vec::new();
    let mut adapter_index: u32 = 0;

    loop {
        let mut adapter: DISPLAY_DEVICEW = unsafe { std::mem::zeroed() };
        adapter.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;

        let ok = unsafe { EnumDisplayDevicesW(std::ptr::null(), adapter_index, &mut adapter, 0) };
        if ok == 0 {
            break;
        }
        adapter_index += 1;

        if adapter.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP == 0 {
            continue;
        }

        let is_primary = adapter.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE != 0;

        let mut devmode: DEVMODEW = unsafe { std::mem::zeroed() };
        devmode.dmSize = std::mem::size_of::<DEVMODEW>() as u16;
        let has_mode = unsafe {
            EnumDisplaySettingsW(adapter.DeviceName.as_ptr(), ENUM_CURRENT_SETTINGS, &mut devmode)
        };
        if has_mode == 0 {
            continue;
        }

        // Önce EDID üzerinden gerçek marka/model adını ve fiziksel inç boyutunu bul; yoksa Win32 DeviceString'e düş
        let mut mon_dev: DISPLAY_DEVICEW = unsafe { std::mem::zeroed() };
        mon_dev.cb = std::mem::size_of::<DISPLAY_DEVICEW>() as u32;
        let mut size_inch: Option<f32> = None;
        let mon_name = if unsafe {
            EnumDisplayDevicesW(adapter.DeviceName.as_ptr(), 0, &mut mon_dev, 0)
        } != 0
        {
            let device_id = from_wide(&mon_dev.DeviceID);
            if let Some(meta) = lookup_edid_meta_for_device_id(&device_id) {
                size_inch = meta.size_inch;
                if let Some(edid_name) = meta.name {
                    edid_name
                } else {
                    let name = from_wide(&mon_dev.DeviceString);
                    if name.is_empty() {
                        from_wide(&adapter.DeviceString)
                    } else {
                        name
                    }
                }
            } else {
                let name = from_wide(&mon_dev.DeviceString);
                if name.is_empty() {
                    from_wide(&adapter.DeviceString)
                } else {
                    name
                }
            }
        } else {
            from_wide(&adapter.DeviceString)
        };

        let width = devmode.dmPelsWidth;
        let height = devmode.dmPelsHeight;
        let refresh_hz = devmode.dmDisplayFrequency;

        monitors.push(MonitorInfo {
            name: if mon_name.is_empty() {
                format!("Monitör {}", monitors.len() + 1)
            } else {
                mon_name
            },
            width,
            height,
            resolution: format!("{width}x{height}"),
            refresh_hz,
            size_inch,
            is_primary,
        });
    }

    monitors
}

#[cfg(target_os = "macos")]
pub(super) fn collect_monitors() -> Vec<MonitorInfo> {
    let mut monitors = Vec::new();
    let Ok(output) = std::process::Command::new("system_profiler")
        .args(["SPDisplaysDataType", "-json"])
        .output()
    else {
        return monitors;
    };
    let Ok(val) = serde_json::from_slice::<serde_json::Value>(&output.stdout) else {
        return monitors;
    };
    let Some(gpus) = val.get("SPDisplaysDataType").and_then(|v| v.as_array()) else {
        return monitors;
    };

    for gpu in gpus {
        let Some(displays) = gpu.get("spdisplays_ndrvs").and_then(|v| v.as_array()) else {
            continue;
        };
        for disp in displays {
            let name = disp
                .get("_name")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("Display {}", monitors.len() + 1));
            let is_primary = disp
                .get("spdisplays_main")
                .and_then(|v| v.as_str())
                .map(|s| s.eq_ignore_ascii_case("spdisplays_yes"))
                .unwrap_or(monitors.is_empty());

            // Örnek: "3024 x 1964 Retina" veya "2560 x 1440 @ 120.00Hz"
            let raw_res = disp
                .get("_spdisplays_pixels")
                .or_else(|| disp.get("spdisplays_resolution"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let nums: Vec<u32> = raw_res
                .split(|c: char| !c.is_ascii_digit())
                .filter(|s| !s.is_empty())
                .filter_map(|s| s.parse::<u32>().ok())
                .collect();
            let width = nums.first().copied().unwrap_or(0);
            let height = nums.get(1).copied().unwrap_or(0);
            let refresh_hz = raw_res
                .split('@')
                .nth(1)
                .and_then(|s| s.trim().split(|c: char| !c.is_ascii_digit() && c != '.').next())
                .and_then(|s| s.parse::<f32>().ok())
                .map(|f| f.round() as u32)
                .unwrap_or(60);

            if width > 0 && height > 0 {
                monitors.push(MonitorInfo {
                    name,
                    width,
                    height,
                    resolution: format!("{width}x{height}"),
                    refresh_hz,
                    size_inch: None,
                    is_primary,
                });
            }
        }
    }

    monitors
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub(super) fn collect_monitors() -> Vec<MonitorInfo> {
    Vec::new()
}

#[cfg(all(test, target_os = "windows"))]
mod tests {
    use super::*;

    #[test]
    fn parses_edid_name_and_size() {
        let mut edid = [0u8; 128];
        // ACR (A=1, C=3, R=18) -> 5-bit packed
        let packed: u16 = (1 << 10) | (3 << 5) | 18;
        edid[8..10].copy_from_slice(&packed.to_be_bytes());
        // 60 cm x 34 cm ≈ 27.2 inch
        edid[21] = 60;
        edid[22] = 34;
        // Monitor name descriptor at offset 54
        edid[54..58].copy_from_slice(&[0x00, 0x00, 0x00, 0xFC]);
        let name = b"VG27AQ\n";
        edid[59..59 + name.len()].copy_from_slice(name);

        let meta = parse_edid_monitor_meta(&edid);
        assert_eq!(meta.name.as_deref(), Some("Acer VG27AQ"));
        let inch = meta.size_inch.expect("size_inch expected");
        assert!((inch - 27.2).abs() < 0.2);
    }
}
