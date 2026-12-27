// Donanım ve sistem izleme veri yapıları (serde camelCase JSON çıktısı)
use serde::{Deserialize, Serialize};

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

/// Optima uygulamasının kendi anlık CPU, GPU ve RAM tüketimi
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
    #[serde(default)]
    pub gpu_usage_percent: Option<f32>,
    #[serde(default)]
    pub gpu_mem_used_gb: Option<f64>,
    #[serde(default)]
    pub gpu_mem_total_gb: Option<f64>,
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
            gpu_usage_percent: None,
            gpu_mem_used_gb: None,
            gpu_mem_total_gb: None,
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

/// Dizüstü sistemlerde pil durumu, sağlık yüzdesi ve kapasite bilgisi
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatteryInfo {
    pub charge_percent: u8,
    pub is_charging: bool,
    pub is_plugged_in: bool,
    pub status: String, // "charging" | "discharging" | "full" | "ac"
    pub health_percent: Option<u8>,
    pub design_capacity_mwh: Option<u32>,
    pub full_charge_capacity_mwh: Option<u32>,
    pub cycle_count: Option<u32>,
    pub time_remaining_min: Option<u32>,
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
    pub battery: Option<BatteryInfo>,
    pub app_usage: AppUsage,
    pub sensors: SensorSnapshot,
}
