// Windows Kayıt Defteri (winreg) üzerinden GPU algılama ve harici/dahili sınıflandırma
use super::types::GpuInfo;

/// GPU listesinde NVIDIA donanımı bulunup bulunmadığını kontrol eder
pub(super) fn detect_has_nvidia(gpus: &[GpuInfo]) -> bool {
    gpus.iter().any(|g| {
        let lower = g.name.to_lowercase();
        lower.contains("nvidia")
            || lower.contains("geforce")
            || lower.contains("rtx")
            || lower.contains("gtx")
            || lower.contains("quadro")
    })
}

/// Ekran kartının harici ("dedicated") mi dahili ("integrated") mi olduğunu sınıflandırır
#[cfg(target_os = "windows")]
fn classify_gpu_kind(name: &str) -> &'static str {
    let lower = name.to_lowercase();
    if lower.contains("nvidia")
        || lower.contains("geforce")
        || lower.contains("rtx")
        || lower.contains("gtx")
        || lower.contains("quadro")
        || lower.contains("radeon rx")
        || lower.contains("radeon pro")
        || (lower.contains("intel") && lower.contains("arc") && !lower.contains("graphics"))
    {
        return "dedicated";
    }
    if lower.contains("uhd")
        || lower.contains("iris")
        || lower.contains("intel(r) hd")
        || lower.contains("intel hd")
        || lower.contains("intel(r) graphics")
        || lower.contains("radeon(tm) graphics")
        || lower.contains("vega")
        || lower.contains("apu")
    {
        return "integrated";
    }
    "dedicated"
}

/// Tüm GPU'ları okur; harici (dedicated) kartı başa koyar
pub(super) fn detect_gpus() -> Vec<GpuInfo> {
    let mut found: Vec<GpuInfo> = Vec::new();

    #[cfg(target_os = "windows")]
    {
        use winreg::enums::HKEY_LOCAL_MACHINE;
        use winreg::RegKey;

        let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
        let base_path =
            r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}";

        if let Ok(class_key) = hklm.open_subkey(base_path) {
            for idx in 0..10 {
                let sub = format!("{idx:04}");
                if let Ok(adapter) = class_key.open_subkey(sub) {
                    if let Ok(desc) = adapter.get_value::<String, _>("DriverDesc") {
                        let trimmed = desc.trim();
                        if trimmed.is_empty()
                            || trimmed.to_lowercase().contains("microsoft basic")
                            || trimmed.to_lowercase().contains("virtual")
                            || trimmed.to_lowercase().contains("parsec")
                            || trimmed.to_lowercase().contains("iddsample")
                        {
                            continue;
                        }
                        if found.iter().any(|g| g.name.eq_ignore_ascii_case(trimmed)) {
                            continue;
                        }
                        found.push(GpuInfo {
                            name: trimmed.to_string(),
                            kind: classify_gpu_kind(trimmed).to_string(),
                        });
                    }
                }
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(output) = std::process::Command::new("system_profiler")
            .args(["SPDisplaysDataType", "-json"])
            .output()
        {
            if let Ok(val) = serde_json::from_slice::<serde_json::Value>(&output.stdout) {
                if let Some(items) = val.get("SPDisplaysDataType").and_then(|v| v.as_array()) {
                    for item in items {
                        if let Some(model) = item.get("sppci_model").and_then(|v| v.as_str()) {
                            let trimmed = model.trim();
                            if trimmed.is_empty()
                                || found.iter().any(|g| g.name.eq_ignore_ascii_case(trimmed))
                            {
                                continue;
                            }
                            let lower = trimmed.to_lowercase();
                            let kind = if lower.contains("radeon pro")
                                || lower.contains("radeon rx")
                                || lower.contains("nvidia")
                                || lower.contains("geforce")
                            {
                                "dedicated"
                            } else {
                                "integrated"
                            };
                            found.push(GpuInfo {
                                name: trimmed.to_string(),
                                kind: kind.to_string(),
                            });
                        }
                    }
                }
            }
        }
    }

    // Harici (dedicated) GPU her zaman ilk sırada (dizüstü Optimus/Switchable için kritik)
    found.sort_by_key(|g| if g.kind == "dedicated" { 0 } else { 1 });
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "windows")]
    #[test]
    fn classifies_dedicated_and_integrated_gpus() {
        assert_eq!(classify_gpu_kind("NVIDIA GeForce RTX 5070"), "dedicated");
        assert_eq!(classify_gpu_kind("AMD Radeon RX 9070 XT"), "dedicated");
        assert_eq!(classify_gpu_kind("Intel(R) Arc(TM) A770"), "dedicated");
        assert_eq!(classify_gpu_kind("Intel(R) UHD Graphics 630"), "integrated");
        assert_eq!(classify_gpu_kind("Intel(R) Iris(R) Xe Graphics"), "integrated");
        assert_eq!(classify_gpu_kind("AMD Radeon(TM) Graphics"), "integrated");
    }

    #[test]
    fn detects_nvidia_presence() {
        assert!(detect_has_nvidia(&[GpuInfo {
            name: "NVIDIA GeForce RTX 5070".to_string(),
            kind: "dedicated".to_string(),
        }]));
        assert!(!detect_has_nvidia(&[GpuInfo {
            name: "AMD Radeon RX 9070 XT".to_string(),
            kind: "dedicated".to_string(),
        }]));
    }
}
