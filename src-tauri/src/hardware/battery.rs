// Dizüstü sistemler için pil durumu, sağlık yüzdesi, kapasite ve döngü sayısı okuma modülü
// Gizli PowerShell çağrısı kullanmadan doğrudan yerel işletim sistemi API'lerini kullanır.
use super::types::BatteryInfo;

/// Pilin şarj, priz ve doluluk değerlerinden arayüz durum etiketini üretir
pub(super) fn classify_battery_status(
    is_charging: bool,
    is_plugged_in: bool,
    charge_percent: u8,
) -> &'static str {
    if is_charging {
        "charging"
    } else if is_plugged_in && charge_percent >= 99 {
        "full"
    } else if is_plugged_in {
        "ac"
    } else {
        "discharging"
    }
}

/// Tasarım ve tam şarj kapasitelerinden yuvarlanmış pil sağlık yüzdesini (%1–100) hesaplar
pub(super) fn compute_health_percent(design: u32, full: u32) -> Option<u8> {
    if design == 0 || full == 0 {
        return None;
    }
    let pct = ((full as f64 / design as f64) * 100.0)
        .round()
        .clamp(1.0, 100.0);
    Some(pct as u8)
}

#[cfg(target_os = "windows")]
pub(super) fn collect_battery() -> Option<BatteryInfo> {
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, INVALID_HANDLE_VALUE};

    #[repr(C)]
    struct SystemPowerStatus {
        ac_line_status: u8,
        battery_flag: u8,
        battery_life_percent: u8,
        system_status_flag: u8,
        battery_life_time: u32,
        battery_full_life_time: u32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    #[repr(C)]
    struct SpDeviceInterfaceData {
        cb_size: u32,
        interface_class_guid: Guid,
        flags: u32,
        reserved: usize,
    }

    #[repr(C)]
    struct BatteryQueryInformation {
        battery_tag: u32,
        information_level: u32,
        at_rate: i32,
    }

    #[repr(C)]
    struct BatteryInformation {
        capabilities: u32,
        technology: u8,
        reserved: [u8; 3],
        chemistry: [u8; 4],
        designed_capacity: u32,
        full_charged_capacity: u32,
        default_alert1: u32,
        default_alert2: u32,
        critical_bias: u32,
        cycle_count: u32,
    }

    struct HandleGuard(HANDLE);
    impl Drop for HandleGuard {
        fn drop(&mut self) {
            if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
                unsafe {
                    CloseHandle(self.0);
                }
            }
        }
    }

    struct DevInfoGuard(*mut c_void);
    impl Drop for DevInfoGuard {
        fn drop(&mut self) {
            if !self.0.is_null() && self.0 != INVALID_HANDLE_VALUE {
                unsafe {
                    SetupDiDestroyDeviceInfoList(self.0);
                }
            }
        }
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetSystemPowerStatus(lp_system_power_status: *mut SystemPowerStatus) -> i32;
        fn CreateFileW(
            lp_file_name: *const u16,
            dw_desired_access: u32,
            dw_share_mode: u32,
            lp_security_attributes: *const c_void,
            dw_creation_disposition: u32,
            dw_flags_and_attributes: u32,
            h_template_file: HANDLE,
        ) -> HANDLE;
        fn DeviceIoControl(
            h_device: HANDLE,
            dw_io_control_code: u32,
            lp_in_buffer: *const c_void,
            n_in_buffer_size: u32,
            lp_out_buffer: *mut c_void,
            n_out_buffer_size: u32,
            lp_bytes_returned: *mut u32,
            lp_overlapped: *mut c_void,
        ) -> i32;
    }

    #[link(name = "setupapi")]
    extern "system" {
        fn SetupDiGetClassDevsW(
            class_guid: *const Guid,
            enumerator: *const u16,
            hwnd_parent: *mut c_void,
            flags: u32,
        ) -> *mut c_void;
        fn SetupDiEnumDeviceInterfaces(
            device_info_set: *mut c_void,
            device_info_data: *const c_void,
            interface_class_guid: *const Guid,
            member_index: u32,
            device_interface_data: *mut SpDeviceInterfaceData,
        ) -> i32;
        fn SetupDiGetDeviceInterfaceDetailW(
            device_info_set: *mut c_void,
            device_interface_data: *mut SpDeviceInterfaceData,
            device_interface_detail_data: *mut c_void,
            device_interface_detail_data_size: u32,
            required_size: *mut u32,
            device_info_data: *mut c_void,
        ) -> i32;
        fn SetupDiDestroyDeviceInfoList(device_info_set: *mut c_void) -> i32;
    }

    let mut power = SystemPowerStatus {
        ac_line_status: 0,
        battery_flag: 0,
        battery_life_percent: 0,
        system_status_flag: 0,
        battery_life_time: u32::MAX,
        battery_full_life_time: u32::MAX,
    };

    if unsafe { GetSystemPowerStatus(&mut power) } == 0 {
        return None;
    }

    // Masaüstü veya pil bulunmayan sistemlerde erken çıkış
    if power.battery_flag == 128 || power.battery_flag == 255 || power.battery_life_percent > 100 {
        return None;
    }

    let charge_percent = power.battery_life_percent.min(100);
    let is_plugged_in = power.ac_line_status == 1;
    let is_charging = (power.battery_flag & 8) != 0;
    let status = classify_battery_status(is_charging, is_plugged_in, charge_percent).to_string();
    let time_remaining_min =
        if !is_plugged_in && power.battery_life_time != u32::MAX && power.battery_life_time > 0 {
            Some((power.battery_life_time / 60).max(1))
        } else {
            None
        };

    // Pil kapasitesi, sağlık ve döngü sayısını SetupAPI + IOCTL ile sorgula
    const GUID_DEVICE_BATTERY: Guid = Guid {
        data1: 0x7263_1e54,
        data2: 0x78a4,
        data3: 0x11d0,
        data4: [0xbc, 0xf7, 0x00, 0xaa, 0x00, 0xb7, 0xb3, 0x2a],
    };
    const DIGCF_PRESENT: u32 = 0x02;
    const DIGCF_DEVICEINTERFACE: u32 = 0x10;
    const GENERIC_READ: u32 = 0x8000_0000;
    const GENERIC_WRITE: u32 = 0x4000_0000;
    const FILE_SHARE_READ: u32 = 0x0000_0001;
    const FILE_SHARE_WRITE: u32 = 0x0000_0002;
    const OPEN_EXISTING: u32 = 3;
    const FILE_ATTRIBUTE_NORMAL: u32 = 0x0000_0080;
    const IOCTL_BATTERY_QUERY_TAG: u32 = 0x0029_4040;
    const IOCTL_BATTERY_QUERY_INFORMATION: u32 = 0x0029_4044;
    const BATTERY_CAPACITY_RELATIVE: u32 = 0x4000_0000;

    #[cfg(target_pointer_width = "64")]
    const DETAIL_CB_SIZE: u32 = 8;
    #[cfg(target_pointer_width = "32")]
    const DETAIL_CB_SIZE: u32 = 6;

    let mut total_design_mwh: u32 = 0;
    let mut total_full_mwh: u32 = 0;
    let mut rel_design: u32 = 0;
    let mut rel_full: u32 = 0;
    let mut max_cycles: u32 = 0;

    let raw_dev_info = unsafe {
        SetupDiGetClassDevsW(
            &GUID_DEVICE_BATTERY,
            null(),
            null_mut(),
            DIGCF_PRESENT | DIGCF_DEVICEINTERFACE,
        )
    };
    if !raw_dev_info.is_null() && raw_dev_info != INVALID_HANDLE_VALUE {
        let dev_info = DevInfoGuard(raw_dev_info);

        for index in 0..8u32 {
            let mut iface_data = SpDeviceInterfaceData {
                cb_size: std::mem::size_of::<SpDeviceInterfaceData>() as u32,
                interface_class_guid: Guid {
                    data1: 0,
                    data2: 0,
                    data3: 0,
                    data4: [0; 8],
                },
                flags: 0,
                reserved: 0,
            };

            let enum_ok = unsafe {
                SetupDiEnumDeviceInterfaces(
                    dev_info.0,
                    null(),
                    &GUID_DEVICE_BATTERY,
                    index,
                    &mut iface_data,
                )
            };
            if enum_ok == 0 {
                break;
            }

            let mut required_size: u32 = 0;
            unsafe {
                SetupDiGetDeviceInterfaceDetailW(
                    dev_info.0,
                    &mut iface_data,
                    null_mut(),
                    0,
                    &mut required_size,
                    null_mut(),
                );
            }
            if !(8..=4096).contains(&required_size) {
                continue;
            }

            let mut detail_buf = vec![0u8; required_size as usize];
            detail_buf[0..4].copy_from_slice(&DETAIL_CB_SIZE.to_ne_bytes());

            let detail_ok = unsafe {
                SetupDiGetDeviceInterfaceDetailW(
                    dev_info.0,
                    &mut iface_data,
                    detail_buf.as_mut_ptr().cast::<c_void>(),
                    required_size,
                    &mut required_size,
                    null_mut(),
                )
            };
            if detail_ok == 0 {
                continue;
            }

            // SP_DEVICE_INTERFACE_DETAIL_DATA_W.DevicePath byte 4'ten itibaren UTF-16 null-sonlu başlar
            let mut path_utf16: Vec<u16> = Vec::new();
            for chunk in detail_buf[4..].chunks_exact(2) {
                let unit = u16::from_ne_bytes([chunk[0], chunk[1]]);
                if unit == 0 {
                    break;
                }
                path_utf16.push(unit);
            }
            if path_utf16.is_empty() {
                continue;
            }
            path_utf16.push(0);

            let mut raw_handle = unsafe {
                CreateFileW(
                    path_utf16.as_ptr(),
                    GENERIC_READ | GENERIC_WRITE,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    null(),
                    OPEN_EXISTING,
                    FILE_ATTRIBUTE_NORMAL,
                    null_mut(),
                )
            };
            if raw_handle.is_null() || raw_handle == INVALID_HANDLE_VALUE {
                raw_handle = unsafe {
                    CreateFileW(
                        path_utf16.as_ptr(),
                        GENERIC_READ,
                        FILE_SHARE_READ | FILE_SHARE_WRITE,
                        null(),
                        OPEN_EXISTING,
                        FILE_ATTRIBUTE_NORMAL,
                        null_mut(),
                    )
                };
            }
            if raw_handle.is_null() || raw_handle == INVALID_HANDLE_VALUE {
                continue;
            }
            let handle = HandleGuard(raw_handle);

            let wait_timeout: u32 = 0;
            let mut battery_tag: u32 = 0;
            let mut bytes_returned: u32 = 0;
            let tag_ok = unsafe {
                DeviceIoControl(
                    handle.0,
                    IOCTL_BATTERY_QUERY_TAG,
                    (&wait_timeout as *const u32).cast::<c_void>(),
                    std::mem::size_of::<u32>() as u32,
                    (&mut battery_tag as *mut u32).cast::<c_void>(),
                    std::mem::size_of::<u32>() as u32,
                    &mut bytes_returned,
                    null_mut(),
                )
            };
            if tag_ok == 0 || battery_tag == 0 {
                continue;
            }

            let query = BatteryQueryInformation {
                battery_tag,
                information_level: 0, // BatteryInformation
                at_rate: 0,
            };
            let mut info = BatteryInformation {
                capabilities: 0,
                technology: 0,
                reserved: [0; 3],
                chemistry: [0; 4],
                designed_capacity: 0,
                full_charged_capacity: 0,
                default_alert1: 0,
                default_alert2: 0,
                critical_bias: 0,
                cycle_count: 0,
            };
            bytes_returned = 0;
            let info_ok = unsafe {
                DeviceIoControl(
                    handle.0,
                    IOCTL_BATTERY_QUERY_INFORMATION,
                    (&query as *const BatteryQueryInformation).cast::<c_void>(),
                    std::mem::size_of::<BatteryQueryInformation>() as u32,
                    (&mut info as *mut BatteryInformation).cast::<c_void>(),
                    std::mem::size_of::<BatteryInformation>() as u32,
                    &mut bytes_returned,
                    null_mut(),
                )
            };
            if info_ok == 0 {
                continue;
            }

            if info.designed_capacity > 0 && info.full_charged_capacity > 0 {
                if (info.capabilities & BATTERY_CAPACITY_RELATIVE) != 0 {
                    rel_design = rel_design.saturating_add(info.designed_capacity);
                    rel_full = rel_full.saturating_add(info.full_charged_capacity);
                } else {
                    total_design_mwh = total_design_mwh.saturating_add(info.designed_capacity);
                    total_full_mwh = total_full_mwh.saturating_add(info.full_charged_capacity);
                }
            }

            if info.cycle_count > 0 {
                max_cycles = max_cycles.max(info.cycle_count);
            }
        }
    }

    let design_capacity_mwh = if total_design_mwh > 0 {
        Some(total_design_mwh)
    } else {
        None
    };
    let full_charge_capacity_mwh = if total_full_mwh > 0 {
        Some(total_full_mwh)
    } else {
        None
    };
    let health_percent = compute_health_percent(total_design_mwh, total_full_mwh)
        .or_else(|| compute_health_percent(rel_design, rel_full));
    let cycle_count = if max_cycles > 0 {
        Some(max_cycles)
    } else {
        None
    };

    Some(BatteryInfo {
        charge_percent,
        is_charging,
        is_plugged_in,
        status,
        health_percent,
        design_capacity_mwh,
        full_charge_capacity_mwh,
        cycle_count,
        time_remaining_min,
    })
}

#[cfg(target_os = "macos")]
pub(super) fn collect_battery() -> Option<BatteryInfo> {
    use serde_json::Value;
    use std::process::Command;

    fn parse_bool(val: &Value) -> Option<bool> {
        if let Some(b) = val.as_bool() {
            return Some(b);
        }
        val.as_str().and_then(|s| {
            let low = s.trim().to_ascii_lowercase();
            match low.as_str() {
                "true" | "yes" | "sppower_battery_yes" | "1" => Some(true),
                "false" | "no" | "sppower_battery_no" | "0" => Some(false),
                _ => None,
            }
        })
    }

    fn parse_u32(val: &Value) -> Option<u32> {
        val.as_u64()
            .and_then(|v| u32::try_from(v).ok())
            .or_else(|| val.as_str().and_then(|s| s.trim().parse::<u32>().ok()))
    }

    fn parse_percent_str(s: &str) -> Option<u8> {
        let digits: String = s.chars().take_while(|c| c.is_ascii_digit()).collect();
        digits.parse::<u8>().ok().map(|v| v.clamp(1, 100))
    }

    fn parse_ioreg_u32(text: &str, key: &str) -> Option<u32> {
        let pattern = format!("\"{key}\"");
        for line in text.lines() {
            if let Some(idx) = line.find(&pattern) {
                let after = &line[idx + pattern.len()..];
                if let Some(eq_idx) = after.find('=') {
                    let num_str: String = after[eq_idx + 1..]
                        .trim()
                        .chars()
                        .take_while(|c| c.is_ascii_digit())
                        .collect();
                    if let Ok(v) = num_str.parse::<u32>() {
                        return Some(v);
                    }
                }
            }
        }
        None
    }

    let output = Command::new("system_profiler")
        .args(["SPPowerDataType", "-json"])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }

    let root: Value = serde_json::from_slice(&output.stdout).ok()?;
    let entries = root.get("SPPowerDataType")?.as_array()?;

    let battery_entry = entries.iter().find(|item| {
        item.get("sppower_battery_charge_info").is_some()
            || item.get("sppower_battery_health_info").is_some()
    })?;

    let charge_info = battery_entry.get("sppower_battery_charge_info");
    let health_info = battery_entry.get("sppower_battery_health_info");

    let charge_percent = charge_info
        .and_then(|c| c.get("sppower_battery_state_of_charge"))
        .and_then(parse_u32)
        .or_else(|| {
            let cur = charge_info
                .and_then(|c| c.get("sppower_battery_current_capacity"))
                .and_then(parse_u32)?;
            let max = charge_info
                .and_then(|c| c.get("sppower_battery_max_capacity"))
                .and_then(parse_u32)?;
            if max == 0 {
                None
            } else {
                Some(((cur as f64 / max as f64) * 100.0).round() as u32)
            }
        })?
        .min(100) as u8;

    let is_charging = charge_info
        .and_then(|c| c.get("sppower_battery_is_charging"))
        .and_then(parse_bool)
        .unwrap_or(false);

    let is_plugged_in = charge_info
        .and_then(|c| c.get("sppower_battery_charger_connected"))
        .and_then(parse_bool)
        .or_else(|| {
            entries.iter().find_map(|item| {
                item.get("sppower_battery_charger_connected")
                    .and_then(parse_bool)
            })
        })
        .unwrap_or(is_charging);

    let cycle_count = health_info
        .and_then(|h| h.get("sppower_battery_cycle_count"))
        .and_then(parse_u32)
        .filter(|&c| c > 0);

    let mut health_percent = health_info
        .and_then(|h| h.get("sppower_battery_health_maximum_capacity"))
        .and_then(Value::as_str)
        .and_then(parse_percent_str);

    let mut design_capacity_mwh: Option<u32> = None;
    let mut full_charge_capacity_mwh: Option<u32> = None;
    let mut time_remaining_min: Option<u32> = None;

    if let Ok(ioreg_out) = Command::new("ioreg")
        .args(["-rn", "AppleSmartBattery"])
        .output()
    {
        if ioreg_out.status.success() {
            let text = String::from_utf8_lossy(&ioreg_out.stdout);
            let voltage_mv = parse_ioreg_u32(&text, "Voltage").unwrap_or(0);
            let design_mah = parse_ioreg_u32(&text, "DesignCapacity");
            let full_mah = parse_ioreg_u32(&text, "AppleRawMaxCapacity")
                .or_else(|| parse_ioreg_u32(&text, "NominalChargeCapacity"));

            if voltage_mv > 0 {
                design_capacity_mwh = design_mah
                    .map(|mah| ((mah as u64 * voltage_mv as u64) / 1000) as u32)
                    .filter(|&v| v > 0);
                full_charge_capacity_mwh = full_mah
                    .map(|mah| ((mah as u64 * voltage_mv as u64) / 1000) as u32)
                    .filter(|&v| v > 0);
            }

            if health_percent.is_none() {
                if let (Some(d), Some(f)) = (design_capacity_mwh, full_charge_capacity_mwh) {
                    health_percent = compute_health_percent(d, f);
                } else if let (Some(d), Some(f)) = (design_mah, full_mah) {
                    health_percent = compute_health_percent(d, f);
                }
            }

            if !is_plugged_in {
                if let Some(t) = parse_ioreg_u32(&text, "TimeRemaining") {
                    if t > 0 && t < 65535 {
                        time_remaining_min = Some(t);
                    }
                }
            }
        }
    }

    let status = classify_battery_status(is_charging, is_plugged_in, charge_percent).to_string();

    Some(BatteryInfo {
        charge_percent,
        is_charging,
        is_plugged_in,
        status,
        health_percent,
        design_capacity_mwh,
        full_charge_capacity_mwh,
        cycle_count,
        time_remaining_min,
    })
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub(super) fn collect_battery() -> Option<BatteryInfo> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_percent_normal_clamped_and_zero() {
        assert_eq!(compute_health_percent(60_000, 54_000), Some(90));
        assert_eq!(compute_health_percent(50_000, 52_500), Some(100));
        assert_eq!(compute_health_percent(0, 50_000), None);
        assert_eq!(compute_health_percent(50_000, 0), None);
        assert_eq!(compute_health_percent(0, 0), None);
    }

    #[test]
    fn classify_battery_status_states() {
        assert_eq!(classify_battery_status(true, true, 64), "charging");
        assert_eq!(classify_battery_status(true, false, 64), "charging");
        assert_eq!(classify_battery_status(false, true, 100), "full");
        assert_eq!(classify_battery_status(false, true, 99), "full");
        assert_eq!(classify_battery_status(false, true, 80), "ac");
        assert_eq!(classify_battery_status(false, false, 80), "discharging");
        assert_eq!(classify_battery_status(false, false, 100), "discharging");
    }
}
