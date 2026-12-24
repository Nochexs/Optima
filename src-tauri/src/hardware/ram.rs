// SMBIOS Type 17 (Memory Device) tablosundan RAM marka, model, DDR türü, hız ve modül sayısı okuma
use super::types::RamDetails;

/// Fiziksel RAM modül özetini PowerShell kullanmadan doğrudan SMBIOS'tan okur
#[cfg(target_os = "windows")]
pub(super) fn collect_ram_details() -> Option<RamDetails> {
    use windows_sys::Win32::System::SystemInformation::GetSystemFirmwareTable;

    const RSMB_SIG: u32 = u32::from_be_bytes(*b"RSMB");

    let needed = unsafe { GetSystemFirmwareTable(RSMB_SIG, 0, std::ptr::null_mut(), 0) };
    if needed < 8 {
        return None;
    }

    let mut raw = vec![0u8; needed as usize];
    let written = unsafe { GetSystemFirmwareTable(RSMB_SIG, 0, raw.as_mut_ptr(), needed) };
    if written < 8 {
        return None;
    }

    // RawSMBIOSData başlığı 8 byte; sonrası SMBIOS yapılarıdır
    let data = &raw[8..written as usize];
    let mut offset = 0usize;

    let mut sticks: u32 = 0;
    let mut brands: Vec<String> = Vec::new();
    let mut models: Vec<String> = Vec::new();
    let mut ddr_type: Option<String> = None;
    let mut speeds: Vec<u32> = Vec::new();

    while offset + 4 <= data.len() {
        let tbl_type = data[offset];
        let tbl_len = data[offset + 1] as usize;
        if tbl_len < 4 || offset + tbl_len > data.len() {
            break;
        }

        // String tablosunun sonunu (çift null byte) bul
        let mut str_pos = offset + tbl_len;
        let mut strings: Vec<&str> = Vec::new();
        while str_pos < data.len() {
            if data[str_pos] == 0 {
                if str_pos + 1 < data.len() && data[str_pos + 1] == 0 {
                    str_pos += 2;
                    break;
                }
                str_pos += 1;
                break;
            }
            let start = str_pos;
            while str_pos < data.len() && data[str_pos] != 0 {
                str_pos += 1;
            }
            if let Ok(s) = std::str::from_utf8(&data[start..str_pos]) {
                strings.push(s);
            }
            str_pos += 1;
        }
        if str_pos > data.len() {
            break;
        }

        if tbl_type == 17 && tbl_len >= 0x1B {
            let size_field = u16::from_le_bytes([data[offset + 0x0C], data[offset + 0x0D]]);
            let has_module = size_field != 0 && size_field != 0xFFFF;
            if has_module {
                sticks += 1;

                if ddr_type.is_none() && tbl_len > 0x12 {
                    ddr_type = match data[offset + 0x12] {
                        0x18 => Some("DDR3".to_string()),
                        0x1A => Some("DDR4".to_string()),
                        0x1E => Some("LPDDR4".to_string()),
                        0x22 => Some("DDR5".to_string()),
                        0x23 => Some("LPDDR5".to_string()),
                        _ => None,
                    };
                }

                // Önce Configured Memory Speed (0x20), yoksa Max Speed (0x15)
                let cfg_speed = if tbl_len >= 0x22 {
                    u16::from_le_bytes([data[offset + 0x20], data[offset + 0x21]]) as u32
                } else {
                    0
                };
                let max_speed = if tbl_len >= 0x17 {
                    u16::from_le_bytes([data[offset + 0x15], data[offset + 0x16]]) as u32
                } else {
                    0
                };
                let chosen = if cfg_speed > 0 && cfg_speed < 0xFFFF {
                    cfg_speed
                } else if max_speed > 0 && max_speed < 0xFFFF {
                    max_speed
                } else {
                    0
                };
                if chosen > 0 {
                    speeds.push(chosen);
                }

                if tbl_len > 0x17 {
                    if let Some(raw_brand) = get_smbios_string(&strings, data[offset + 0x17]) {
                        let norm = normalize_ram_brand(&raw_brand);
                        if !brands.iter().any(|b| b.eq_ignore_ascii_case(&norm)) {
                            brands.push(norm);
                        }
                    }
                }
                if tbl_len > 0x1A {
                    if let Some(raw_model) = get_smbios_string(&strings, data[offset + 0x1A]) {
                        if !models.iter().any(|m| m.eq_ignore_ascii_case(&raw_model)) {
                            models.push(raw_model);
                        }
                    }
                }
            }
        }

        if tbl_type == 127 {
            break;
        }
        offset = str_pos;
    }

    if sticks == 0 {
        return None;
    }

    let brand = if brands.is_empty() {
        None
    } else if brands.len() == 1 {
        brands.into_iter().next()
    } else {
        Some(brands.join(" / "))
    };
    let model = if models.is_empty() {
        None
    } else if models.len() == 1 {
        models.into_iter().next()
    } else {
        Some(models.into_iter().take(2).collect::<Vec<_>>().join(" / "))
    };
    // Karışık modüllerde efektif hız en düşük çalışan modülün hızıdır
    let speed_mhz = speeds.into_iter().min();

    Some(RamDetails {
        brand,
        model,
        ddr_type,
        speed_mhz,
        sticks,
    })
}

#[cfg(target_os = "macos")]
pub(super) fn collect_ram_details() -> Option<RamDetails> {
    let output = std::process::Command::new("system_profiler")
        .args(["SPMemoryDataType", "-json"])
        .output()
        .ok()?;
    let val = serde_json::from_slice::<serde_json::Value>(&output.stdout).ok()?;
    let items = val.get("SPMemoryDataType").and_then(|v| v.as_array())?;
    let first = items.first()?;

    let ddr_type = first
        .get("dimm_type")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let brand = first
        .get("dimm_manufacturer")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let speed_mhz = first
        .get("dimm_speed")
        .and_then(|v| v.as_str())
        .and_then(|s| s.split_whitespace().next()?.parse::<u32>().ok());
    let sticks = first
        .get("_items")
        .and_then(|v| v.as_array())
        .map(|arr| arr.len() as u32)
        .filter(|&n| n > 0)
        .unwrap_or(1);

    Some(RamDetails {
        brand,
        model: None,
        ddr_type,
        speed_mhz,
        sticks,
    })
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub(super) fn collect_ram_details() -> Option<RamDetails> {
    None
}

#[cfg(target_os = "windows")]
fn get_smbios_string(strings: &[&str], index: u8) -> Option<String> {
    if index == 0 {
        return None;
    }
    let s = strings.get((index - 1) as usize)?.trim();
    if s.is_empty()
        || s.eq_ignore_ascii_case("unknown")
        || s.eq_ignore_ascii_case("not specified")
        || s.eq_ignore_ascii_case("to be filled by o.e.m.")
        || s.eq_ignore_ascii_case("no dimm")
    {
        return None;
    }
    Some(s.to_string())
}

#[cfg(target_os = "windows")]
fn normalize_ram_brand(raw_mfr: &str) -> String {
    let lower = raw_mfr.to_lowercase();
    if lower.contains("corsair") {
        "Corsair".to_string()
    } else if lower.contains("g.skill") || lower.contains("gskill") || lower.contains("g skill") {
        "G.Skill".to_string()
    } else if lower.contains("kingston") {
        "Kingston".to_string()
    } else if lower.contains("crucial") || lower.contains("micron") {
        "Crucial".to_string()
    } else if lower.contains("team") {
        "TeamGroup".to_string()
    } else if lower.contains("patriot") {
        "Patriot".to_string()
    } else if lower.contains("adata") || lower.contains("xpg") {
        "ADATA XPG".to_string()
    } else if lower.contains("lexar") {
        "Lexar".to_string()
    } else if lower.contains("samsung") {
        "Samsung".to_string()
    } else if lower.contains("hynix") {
        "SK Hynix".to_string()
    } else {
        raw_mfr.trim().to_string()
    }
}
