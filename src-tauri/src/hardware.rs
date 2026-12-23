// Sistem bilgisi, diskler, monitörler, uygulama kaynak kullanımı ve sensör okuma modülü
// Antivirüs yanlış uyarılarını (false positive) önlemek için gizli PowerShell çağrısı içermez.
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use sysinfo::{DiskKind, Disks, Pid, ProcessesToUpdate, System};
use tauri::{AppHandle, Emitter, State};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Tek bir disk bölümünün temel kapasite ve tür bilgisi
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskInfo {
    pub name: String,
    pub mount_point: String,
    pub file_system: String,
    pub kind: String,
    pub total_gb: f64,
    pub available_gb: f64,
    pub used_percent: f32,
}

/// Bağlı monitörün model, çözünürlük, boyut (inç) ve yenileme hızı (Hz) bilgisi
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub resolution: String,
    pub refresh_hz: u32,
    pub size_inch: Option<f32>,
    pub is_primary: bool,
}

/// SMBIOS Type 17 üzerinden okunan fiziksel RAM modül özeti
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RamDetails {
    pub brand: Option<String>,
    pub model: Option<String>,
    pub ddr_type: Option<String>,
    pub speed_mhz: Option<u32>,
    pub sticks: u32,
}

/// Optima uygulamasının kendi anlık CPU ve RAM tüketimi
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUsage {
    pub cpu_percent: f32,
    pub ram_mb: f64,
    pub gpu_percent: Option<f32>,
}

/// Sidecar'dan gelen tek bir diskin SMART sağlık verisi
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartDiskHealth {
    pub device: String,
    pub health_percent: Option<u8>,
    pub temp_c: Option<f32>,
    pub status: String,
}

/// Harici sensör sidecar'ının döndürdüğü veri yapısı
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SensorSnapshot {
    pub status: String,
    pub cpu_temp_c: Option<f32>,
    pub gpu_temp_c: Option<f32>,
    #[serde(default)]
    pub gpu_fan_percent: Option<u8>,
    #[serde(default)]
    pub gpu_fan_rpm: Option<u32>,
    pub cpu_voltage_v: Option<f32>,
    pub smart_disks: Vec<SmartDiskHealth>,
}

impl SensorSnapshot {
    /// Sidecar mevcut değilken veya yanıt veremediğinde güvenli yedek değer üretir
    pub fn unavailable(status: &str) -> Self {
        Self {
            status: status.to_string(),
            cpu_temp_c: None,
            gpu_temp_c: None,
            gpu_fan_percent: None,
            gpu_fan_rpm: None,
            cpu_voltage_v: None,
            smart_disks: Vec::new(),
        }
    }
}

/// Sistemde algılanan tek bir ekran kartı (Harici / Dahili ayrımıyla)
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuInfo {
    pub name: String,
    pub kind: String, // "dedicated" | "integrated"
}

/// Arayüze gönderilen tam sistem anlık görüntüsü
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemSnapshot {
    pub os_version: String,
    pub cpu_name: String,
    pub cpu_physical_cores: usize,
    pub cpu_cores: usize,
    pub cpu_usage_percent: f32,
    pub ram_total_gb: f64,
    pub ram_used_gb: f64,
    pub ram_details: Option<RamDetails>,
    pub gpu_name: String,
    pub gpus: Vec<GpuInfo>,
    pub disks: Vec<DiskInfo>,
    pub monitors: Vec<MonitorInfo>,
    pub app_usage: AppUsage,
    pub sensors: SensorSnapshot,
}

/// Optima ve tüm WebView2 alt süreçlerinin gerçek GPU kullanımını (%) Windows PDH API ile ölçer
#[cfg(target_os = "windows")]
struct GpuPdhSampler {
    query: isize,
    counter: isize,
    primed: bool,
}

#[cfg(target_os = "windows")]
unsafe impl Send for GpuPdhSampler {}

#[cfg(target_os = "windows")]
impl GpuPdhSampler {
    fn new() -> Option<Self> {
        use windows_sys::Win32::System::Performance::{PdhAddEnglishCounterW, PdhOpenQueryW};

        let mut query: isize = 0;
        let mut counter: isize = 0;
        let path: Vec<u16> = "\\GPU Engine(*)\\Utilization Percentage\0"
            .encode_utf16()
            .collect();

        unsafe {
            if PdhOpenQueryW(std::ptr::null(), 0, &mut query) != 0 {
                return None;
            }
            if PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut counter) != 0 {
                windows_sys::Win32::System::Performance::PdhCloseQuery(query);
                return None;
            }
            Some(Self {
                query,
                counter,
                primed: false,
            })
        }
    }

    fn sample_for_pids(&mut self, pids: &[u32]) -> Option<f32> {
        use windows_sys::Win32::System::Performance::{
            PdhCollectQueryData, PdhGetFormattedCounterArrayW, PDH_FMT_COUNTERVALUE_ITEM_W,
            PDH_FMT_DOUBLE, PDH_MORE_DATA,
        };

        unsafe {
            if PdhCollectQueryData(self.query) != 0 {
                return None;
            }
            // İlk ölçüm yalnızca taban (baseline) değerini toplar
            if !self.primed {
                self.primed = true;
                return Some(0.0);
            }

            let mut buf_size: u32 = 0;
            let mut item_count: u32 = 0;
            let status = PdhGetFormattedCounterArrayW(
                self.counter,
                PDH_FMT_DOUBLE,
                &mut buf_size,
                &mut item_count,
                std::ptr::null_mut(),
            );
            if status != PDH_MORE_DATA || buf_size == 0 {
                return Some(0.0);
            }

            let mut buffer: Vec<u8> = vec![0u8; buf_size as usize];
            let status2 = PdhGetFormattedCounterArrayW(
                self.counter,
                PDH_FMT_DOUBLE,
                &mut buf_size,
                &mut item_count,
                buffer.as_mut_ptr() as *mut PDH_FMT_COUNTERVALUE_ITEM_W,
            );
            if status2 != 0 {
                return Some(0.0);
            }

            let items = std::slice::from_raw_parts(
                buffer.as_ptr() as *const PDH_FMT_COUNTERVALUE_ITEM_W,
                item_count as usize,
            );

            let prefixes: Vec<String> = pids.iter().map(|p| format!("pid_{p}_")).collect();
            let mut total: f64 = 0.0;

            for item in items {
                if item.szName.is_null() {
                    continue;
                }
                let mut len = 0usize;
                while *item.szName.add(len) != 0 {
                    len += 1;
                }
                let name = String::from_utf16_lossy(std::slice::from_raw_parts(item.szName, len));
                if prefixes.iter().any(|pref| name.starts_with(pref)) {
                    let val = item.FmtValue.Anonymous.doubleValue;
                    if val.is_finite() && val > 0.0 {
                        total += val;
                    }
                }
            }

            let clamped = ((total as f32).clamp(0.0, 100.0) * 10.0).round() / 10.0;
            Some(clamped)
        }
    }
}

#[cfg(target_os = "windows")]
impl Drop for GpuPdhSampler {
    fn drop(&mut self) {
        unsafe {
            windows_sys::Win32::System::Performance::PdhCloseQuery(self.query);
        }
    }
}

/// Optima'nın kendi işlem ağacının (WebView2 GPU alt süreçleri dahil) PID listesini toplar
fn collect_descendant_pids(sys: &System, root: Pid) -> Vec<u32> {
    let mut queue = vec![root];
    let mut result = vec![root.as_u32()];
    let mut idx = 0usize;

    while idx < queue.len() {
        let current = queue[idx];
        idx += 1;
        for (pid, proc_info) in sys.processes() {
            if proc_info.parent() == Some(current) {
                let raw = pid.as_u32();
                if !result.contains(&raw) {
                    result.push(raw);
                    queue.push(*pid);
                }
            }
        }
    }

    result
}

/// SMBIOS Type 17 (Memory Device) tablosundan RAM marka, model, DDR türü, hız (MHz) ve modül sayısını okur (PowerShell yok)
#[cfg(target_os = "windows")]
fn collect_ram_details() -> Option<RamDetails> {
    use windows_sys::Win32::System::SystemInformation::GetSystemFirmwareTable;

    const RSMB_SIG: u32 = u32::from_be_bytes(*b"RSMB");

    let needed = unsafe { GetSystemFirmwareTable(RSMB_SIG, 0, std::ptr::null_mut(), 0) };
    if needed < 8 {
        return None;
    }

    let mut raw = vec![0u8; needed as usize];
    let written =
        unsafe { GetSystemFirmwareTable(RSMB_SIG, 0, raw.as_mut_ptr(), needed) };
    if written < 8 {
        return None;
    }

    // RawSMBIOSData başlığı 8 byte; sonrası SMBIOS yapılarıdır
    let data = &raw[8..written as usize];
    let mut offset = 0usize;

    let mut sticks: u32 = 0;
    let mut brand: Option<String> = None;
    let mut model: Option<String> = None;
    let mut ddr_type: Option<String> = None;
    let mut speed_mhz: Option<u32> = None;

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
                if chosen > 0 && speed_mhz.is_none() {
                    speed_mhz = Some(chosen);
                }

                if brand.is_none() && tbl_len > 0x17 {
                    brand = get_smbios_string(&strings, data[offset + 0x17])
                        .map(|s| normalize_ram_brand(&s));
                }
                if model.is_none() && tbl_len > 0x1A {
                    model = get_smbios_string(&strings, data[offset + 0x1A]);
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

    Some(RamDetails {
        brand,
        model,
        ddr_type,
        speed_mhz,
        sticks,
    })
}

#[cfg(not(target_os = "windows"))]
fn collect_ram_details() -> Option<RamDetails> {
    None
}

/// Kalıcı sistem örneği ve canlı akış kontrol durumu
pub struct HardwareState {
    pub system: Arc<Mutex<System>>,
    pub cached_gpu_name: Arc<String>,
    pub cached_gpus: Arc<Vec<GpuInfo>>,
    pub cached_ram_details: Arc<Option<RamDetails>>,
    pub polling_interval_ms: Arc<AtomicU64>,
    pub stream_running: Arc<AtomicBool>,
    #[cfg(target_os = "windows")]
    gpu_sampler: Arc<Mutex<Option<GpuPdhSampler>>>,
}

impl HardwareState {
    pub fn new() -> Self {
        let mut sys = System::new_all();
        sys.refresh_all();

        let gpus = detect_gpus();
        let primary_gpu = gpus
            .first()
            .map(|g| g.name.clone())
            .unwrap_or_else(|| "Bilinmeyen GPU".to_string());

        Self {
            system: Arc::new(Mutex::new(sys)),
            cached_gpu_name: Arc::new(primary_gpu),
            cached_gpus: Arc::new(gpus),
            cached_ram_details: Arc::new(collect_ram_details()),
            polling_interval_ms: Arc::new(AtomicU64::new(2000)),
            stream_running: Arc::new(AtomicBool::new(false)),
            #[cfg(target_os = "windows")]
            gpu_sampler: Arc::new(Mutex::new(GpuPdhSampler::new())),
        }
    }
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

/// Windows Kayıt Defteri (winreg) üzerinden tüm GPU'ları okur; harici (dedicated) kartı başa koyar
fn detect_gpus() -> Vec<GpuInfo> {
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

    // Harici (dedicated) GPU her zaman ilk sırada (dizüstü Optimus/Switchable için kritik)
    found.sort_by_key(|g| if g.kind == "dedicated" { 0 } else { 1 });
    found
}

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
struct EdidMonitorMeta {
    name: Option<String>,
    size_inch: Option<f32>,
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
fn lookup_edid_meta_for_device_id(device_id: &str) -> Option<EdidMonitorMeta> {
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

/// Native Win32 EnumDisplayDevicesW + EnumDisplaySettingsW + EDID ile bağlı monitörleri (gerçek model, çözünürlük, Hz) okur
#[cfg(target_os = "windows")]
fn collect_monitors() -> Vec<MonitorInfo> {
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

#[cfg(not(target_os = "windows"))]
fn collect_monitors() -> Vec<MonitorInfo> {
    Vec::new()
}

/// Optima'nın kendi işlem CPU (%), GPU (%) ve RAM (MB) tüketimini ölçer
fn collect_app_usage(
    sys: &mut System,
    cpu_cores: usize,
    #[cfg(target_os = "windows")] gpu_sampler: &Arc<Mutex<Option<GpuPdhSampler>>>,
) -> AppUsage {
    let self_pid = Pid::from_u32(std::process::id());
    sys.refresh_processes(ProcessesToUpdate::All, true);

    // Optima ve tüm WebView2 torun süreçlerini (GPU süreci dahil) topla
    let tracked_pids = collect_descendant_pids(sys, self_pid);

    #[cfg(target_os = "windows")]
    let gpu_percent = gpu_sampler
        .lock()
        .ok()
        .and_then(|mut guard| guard.as_mut()?.sample_for_pids(&tracked_pids));

    #[cfg(not(target_os = "windows"))]
    let gpu_percent: Option<f32> = None;

    if let Some(proc_info) = sys.process(self_pid) {
        let cores = cpu_cores.max(1) as f32;
        let raw_cpu = proc_info.cpu_usage();
        let cpu_percent = ((raw_cpu / cores) * 10.0).round() / 10.0;
        let ram_mb = ((proc_info.memory() as f64 / (1024.0 * 1024.0)) * 10.0).round() / 10.0;
        return AppUsage {
            cpu_percent,
            ram_mb,
            gpu_percent,
        };
    }

    AppUsage {
        cpu_percent: 0.0,
        ram_mb: 0.0,
        gpu_percent,
    }
}

/// Harici sensör sidecar (.exe) dosyasının olası konumlarını arar
fn locate_sensor_sidecar() -> Option<PathBuf> {
    let exe_dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let candidates = [
        exe_dir.join("optima-sensor-sidecar.exe"),
        exe_dir.join("sidecar").join("optima-sensor-sidecar.exe"),
    ];

    candidates.into_iter().find(|p| p.exists())
}

/// Sidecar yoksa NVIDIA GPU sıcaklığını ve fan hızını tek nvidia-smi çağrısıyla okur
fn read_nvidia_gpu_metrics() -> (Option<f32>, Option<u8>) {
    #[cfg(target_os = "windows")]
    {
        let output = match Command::new("nvidia-smi")
            .args([
                "--query-gpu=temperature.gpu,fan.speed",
                "--format=csv,noheader,nounits",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            Ok(o) if o.status.success() => o,
            _ => return (None, None),
        };

        let text = String::from_utf8_lossy(&output.stdout);
        let Some(first_line) = text.lines().next() else {
            return (None, None);
        };
        let mut parts = first_line.split(',').map(|s| s.trim());
        let temp = parts.next().and_then(|s| s.parse::<f32>().ok());
        let fan = parts
            .next()
            .and_then(|s| s.parse::<u8>().ok())
            .map(|v| v.min(100));
        return (temp, fan);
    }

    #[cfg(not(target_os = "windows"))]
    {
        (None, None)
    }
}

/// NVIDIA resmi nvapi64.dll üzerinden gerçek GPU fan devrini (RPM) okur (kernel sürücüsü yok)
/// RTX 20/30/40/50 serisi için ClientFanCoolersGetStatus, eski kartlar için GetTachReading kullanır.
#[cfg(target_os = "windows")]
fn read_nvidia_fan_rpm() -> Option<u32> {
    use windows_sys::Win32::Foundation::FreeLibrary;
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryA};

    type QueryInterfaceFn = unsafe extern "C" fn(u32) -> *const std::ffi::c_void;
    type NvApiInitFn = unsafe extern "C" fn() -> i32;
    type NvApiEnumGpusFn = unsafe extern "C" fn(*mut *mut std::ffi::c_void, *mut u32) -> i32;
    type NvApiCoolerStatusFn = unsafe extern "C" fn(*mut std::ffi::c_void, *mut u8) -> i32;
    type NvApiGetTachFn = unsafe extern "C" fn(*mut std::ffi::c_void, *mut u32) -> i32;

    const ID_INITIALIZE: u32 = 0x0150_E828;
    const ID_ENUM_PHYSICAL_GPUS: u32 = 0xE5AC_921F;
    const ID_CLIENT_FAN_COOLERS_GET_STATUS: u32 = 0x35AE_D5E8;
    const ID_GPU_GET_TACH_READING: u32 = 0x5F60_8315;

    // Doğrulanmış yapı boyutu: 40 byte başlık + 32 * 52 byte fan kaydı = 1704 byte
    const HDR_SIZE: usize = 40;
    const ITEM_SIZE: usize = 52;
    const TOTAL_SIZE: usize = HDR_SIZE + 32 * ITEM_SIZE;

    unsafe {
        let lib = LoadLibraryA(b"nvapi64.dll\0".as_ptr());
        if lib.is_null() {
            return None;
        }

        let result = (|| -> Option<u32> {
            let qi_addr = GetProcAddress(lib, b"nvapi_QueryInterface\0".as_ptr())?;
            let query_interface: QueryInterfaceFn = std::mem::transmute(qi_addr);

            let init_ptr = query_interface(ID_INITIALIZE);
            let enum_ptr = query_interface(ID_ENUM_PHYSICAL_GPUS);
            if init_ptr.is_null() || enum_ptr.is_null() {
                return None;
            }

            let nv_init: NvApiInitFn = std::mem::transmute(init_ptr);
            let nv_enum: NvApiEnumGpusFn = std::mem::transmute(enum_ptr);

            if nv_init() != 0 {
                return None;
            }

            let mut handles = [std::ptr::null_mut(); 64];
            let mut count: u32 = 0;
            if nv_enum(handles.as_mut_ptr(), &mut count) != 0 || count == 0 {
                return None;
            }

            // 1. Modern NVIDIA (RTX 20/30/40/50) için ClientFanCoolersGetStatus
            let cooler_ptr = query_interface(ID_CLIENT_FAN_COOLERS_GET_STATUS);
            if !cooler_ptr.is_null() {
                let nv_coolers: NvApiCoolerStatusFn = std::mem::transmute(cooler_ptr);
                let mut buf = [0u8; TOTAL_SIZE];
                let ver: u32 = (TOTAL_SIZE as u32) | (1u32 << 16);
                buf[0..4].copy_from_slice(&ver.to_le_bytes());

                if nv_coolers(handles[0], buf.as_mut_ptr()) == 0 {
                    let fan_count = u32::from_le_bytes([buf[4], buf[5], buf[6], buf[7]]) as usize;
                    if fan_count > 0 {
                        let limit = fan_count.min(32);
                        let mut sum_rpm: u64 = 0;
                        for i in 0..limit {
                            let off = HDR_SIZE + i * ITEM_SIZE;
                            let rpm = u32::from_le_bytes([
                                buf[off + 4],
                                buf[off + 5],
                                buf[off + 6],
                                buf[off + 7],
                            ]);
                            sum_rpm += rpm as u64;
                        }
                        return Some((sum_rpm / limit as u64) as u32);
                    }
                }
            }

            // 2. Eski kartlar için GetTachReading yedeği
            let tach_ptr = query_interface(ID_GPU_GET_TACH_READING);
            if !tach_ptr.is_null() {
                let nv_tach: NvApiGetTachFn = std::mem::transmute(tach_ptr);
                let mut rpm: u32 = 0;
                if nv_tach(handles[0], &mut rpm) == 0 {
                    return Some(rpm);
                }
            }

            None
        })();

        let _ = FreeLibrary(lib);
        result
    }
}

#[cfg(not(target_os = "windows"))]
fn read_nvidia_fan_rpm() -> Option<u32> {
    None
}

/// Hafif harici sidecar .exe ile stdin/stdout JSON protokolü üzerinden sensör verisi okur.
fn query_sensor_sidecar() -> SensorSnapshot {
    let Some(sidecar_path) = locate_sensor_sidecar() else {
        let (gpu_temp, gpu_fan) = read_nvidia_gpu_metrics();
        let gpu_fan_rpm = read_nvidia_fan_rpm();
        if gpu_temp.is_some() || gpu_fan.is_some() || gpu_fan_rpm.is_some() {
            return SensorSnapshot {
                status: "partial_native".to_string(),
                cpu_temp_c: None,
                gpu_temp_c: gpu_temp,
                gpu_fan_percent: gpu_fan,
                gpu_fan_rpm,
                cpu_voltage_v: None,
                smart_disks: Vec::new(),
            };
        }
        return SensorSnapshot::unavailable("sidecar_unavailable");
    };

    let mut cmd = Command::new(sidecar_path);
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let Ok(mut child) = cmd.spawn() else {
        return SensorSnapshot::unavailable("sidecar_unavailable");
    };

    if let Some(mut stdin) = child.stdin.take() {
        let _ = writeln!(stdin, r#"{{"cmd":"read"}}"#);
    }

    let snapshot = if let Some(stdout) = child.stdout.take() {
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(bytes) if bytes > 0 => serde_json::from_str::<SensorSnapshot>(line.trim())
                .unwrap_or_else(|_| SensorSnapshot::unavailable("sidecar_error")),
            _ => SensorSnapshot::unavailable("sidecar_error"),
        }
    } else {
        SensorSnapshot::unavailable("sidecar_error")
    };

    let _ = child.wait();
    snapshot
}

/// Bağlı disklerin kapasite ve kullanım özetini doğrudan sysinfo ile toplar
fn collect_disks() -> Vec<DiskInfo> {
    let disks = Disks::new_with_refreshed_list();
    let bytes_per_gb = 1024.0 * 1024.0 * 1024.0;

    let mut list: Vec<DiskInfo> = disks
        .list()
        .iter()
        .map(|disk| {
            let total_gb = (disk.total_space() as f64 / bytes_per_gb * 10.0).round() / 10.0;
            let available_gb =
                (disk.available_space() as f64 / bytes_per_gb * 10.0).round() / 10.0;
            let used_percent = if total_gb > 0.0 {
                (((total_gb - available_gb) / total_gb) * 100.0) as f32
            } else {
                0.0
            };

            let kind = match disk.kind() {
                DiskKind::SSD => "SSD",
                DiskKind::HDD => "HDD",
                DiskKind::Unknown(_) => "Diğer",
            }
            .to_string();

            DiskInfo {
                name: disk.name().to_string_lossy().to_string(),
                mount_point: disk.mount_point().to_string_lossy().to_string(),
                file_system: disk.file_system().to_string_lossy().to_string(),
                kind,
                total_gb,
                available_gb,
                used_percent,
            }
        })
        .collect();

    // C:\ her zaman en başta, ardından kalan sürücüler alfabetik sırada
    list.sort_by(|a, b| {
        let a_is_c = a.mount_point.to_ascii_uppercase().starts_with("C:");
        let b_is_c = b.mount_point.to_ascii_uppercase().starts_with("C:");
        match (a_is_c, b_is_c) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => a
                .mount_point
                .to_ascii_uppercase()
                .cmp(&b.mount_point.to_ascii_uppercase()),
        }
    });

    list
}

/// Mevcut durumdan tek bir SystemSnapshot üretir
fn build_snapshot(
    system_arc: &Arc<Mutex<System>>,
    gpu_name: &str,
    gpus: &[GpuInfo],
    ram_details: &Option<RamDetails>,
    #[cfg(target_os = "windows")] gpu_sampler: &Arc<Mutex<Option<GpuPdhSampler>>>,
) -> SystemSnapshot {
    let mut sys = system_arc.lock().expect("Sistem kilidi alınamadı");
    sys.refresh_cpu_all();
    sys.refresh_memory();

    let cpu_name = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Bilinmeyen CPU".to_string());

    let cpu_cores = sys.cpus().len();
    let cpu_physical_cores = sys.physical_core_count().unwrap_or(cpu_cores);

    let cpu_usage_percent = if cpu_cores == 0 {
        0.0
    } else {
        sys.cpus().iter().map(|c| c.cpu_usage()).sum::<f32>() / cpu_cores as f32
    };

    let bytes_per_gb = 1024.0 * 1024.0 * 1024.0;
    let ram_total_gb = (sys.total_memory() as f64 / bytes_per_gb * 10.0).round() / 10.0;
    let ram_used_gb = (sys.used_memory() as f64 / bytes_per_gb * 10.0).round() / 10.0;
    let app_usage = collect_app_usage(
        &mut sys,
        cpu_cores,
        #[cfg(target_os = "windows")]
        gpu_sampler,
    );
    drop(sys);

    let os_version = System::long_os_version().unwrap_or_else(|| "Windows".to_string());
    let disks = collect_disks();
    let monitors = collect_monitors();
    let sensors = query_sensor_sidecar();

    SystemSnapshot {
        os_version,
        cpu_name,
        cpu_physical_cores,
        cpu_cores,
        cpu_usage_percent,
        ram_total_gb,
        ram_used_gb,
        ram_details: ram_details.clone(),
        gpu_name: gpu_name.to_string(),
        gpus: gpus.to_vec(),
        disks,
        monitors,
        app_usage,
        sensors,
    }
}

/// Arayüzün anlık olarak sistem özeti istemesi için Tauri komutu
#[tauri::command]
pub fn get_system_snapshot(state: State<'_, HardwareState>) -> SystemSnapshot {
    build_snapshot(
        &state.system,
        &state.cached_gpu_name,
        &state.cached_gpus,
        &state.cached_ram_details,
        #[cfg(target_os = "windows")]
        &state.gpu_sampler,
    )
}

/// Rust tarafında pollingIntervalMs ayarına göre "hardware-snapshot" canlı akışını başlatır/günceller
#[tauri::command]
pub fn set_hardware_polling_interval(
    app: AppHandle,
    state: State<'_, HardwareState>,
    interval_ms: u64,
) {
    let clamped = interval_ms.clamp(500, 30_000);
    state.polling_interval_ms.store(clamped, Ordering::Relaxed);

    if state
        .stream_running
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_ok()
    {
        let system_arc = Arc::clone(&state.system);
        let gpu_name = Arc::clone(&state.cached_gpu_name);
        let gpus = Arc::clone(&state.cached_gpus);
        let ram_details = Arc::clone(&state.cached_ram_details);
        let interval_arc = Arc::clone(&state.polling_interval_ms);
        #[cfg(target_os = "windows")]
        let gpu_sampler = Arc::clone(&state.gpu_sampler);

        tauri::async_runtime::spawn(async move {
            loop {
                let wait_ms = interval_arc.load(Ordering::Relaxed);
                std::thread::sleep(Duration::from_millis(wait_ms));

                let snapshot = build_snapshot(
                    &system_arc,
                    &gpu_name,
                    &gpus,
                    &ram_details,
                    #[cfg(target_os = "windows")]
                    &gpu_sampler,
                );
                let _ = app.emit("hardware-snapshot", snapshot);
            }
        });
    }
}
