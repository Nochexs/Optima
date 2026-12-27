// Donanım ve sistem izleme ana koordinasyon modülü
// Antivirüs yanlış uyarılarını (false positive) önlemek için gizli PowerShell çağrısı içermez.
mod app_usage;
mod battery;
mod disks;
mod gpu;
mod monitors;
mod ram;
mod sensors;
mod types;

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use sysinfo::System;
use tauri::{AppHandle, Emitter, State};

use app_usage::collect_app_usage;
#[cfg(target_os = "windows")]
use app_usage::GpuPdhSampler;
use battery::collect_battery;
use disks::collect_disks;
pub(crate) use disks::is_nvme_mount_point;
use gpu::{detect_gpus, detect_has_nvidia};
#[cfg(target_os = "windows")]
pub(crate) use monitors::lookup_edid_meta_for_device_id;
use monitors::collect_monitors;
use ram::collect_ram_details;
use sensors::query_sensor_sidecar;
#[cfg(target_os = "windows")]
use sensors::NvApiFanReader;

use types::BatteryInfo;
pub use types::{DiskInfo, GpuInfo, MonitorInfo, RamDetails, SystemSnapshot};

/// Disk, monitör ve pil verileri için kademeli yenileme önbelleği
struct SlowHardwareCache {
    last_refresh: Option<Instant>,
    disks: Vec<DiskInfo>,
    monitors: Vec<MonitorInfo>,
    battery: Option<BatteryInfo>,
}

impl SlowHardwareCache {
    fn new() -> Self {
        Self {
            last_refresh: None,
            disks: Vec::new(),
            monitors: Vec::new(),
            battery: None,
        }
    }
}

/// Kalıcı sistem örneği ve canlı akış kontrol durumu
pub struct HardwareState {
    pub system: Arc<Mutex<System>>,
    pub cached_os_version: Arc<String>,
    pub cached_gpu_name: Arc<String>,
    pub cached_gpus: Arc<Vec<GpuInfo>>,
    pub cached_ram_details: Arc<Option<RamDetails>>,
    pub has_nvidia_gpu: bool,
    slow_cache: Arc<Mutex<SlowHardwareCache>>,
    pub polling_interval_ms: Arc<AtomicU64>,
    pub stream_running: Arc<AtomicBool>,
    #[cfg(target_os = "windows")]
    gpu_sampler: Arc<Mutex<Option<GpuPdhSampler>>>,
    #[cfg(target_os = "windows")]
    nvapi_reader: Arc<Mutex<Option<NvApiFanReader>>>,
}

impl HardwareState {
    pub fn new() -> Self {
        let mut sys = System::new_all();
        sys.refresh_all();

        let os_version = System::long_os_version().unwrap_or_else(|| "Windows".to_string());
        let gpus = detect_gpus();
        let has_nvidia_gpu = detect_has_nvidia(&gpus);
        let primary_gpu = gpus
            .first()
            .map(|g| g.name.clone())
            .unwrap_or_else(|| "Bilinmeyen GPU".to_string());

        Self {
            system: Arc::new(Mutex::new(sys)),
            cached_os_version: Arc::new(os_version),
            cached_gpu_name: Arc::new(primary_gpu),
            cached_gpus: Arc::new(gpus),
            cached_ram_details: Arc::new(collect_ram_details()),
            has_nvidia_gpu,
            slow_cache: Arc::new(Mutex::new(SlowHardwareCache::new())),
            polling_interval_ms: Arc::new(AtomicU64::new(2000)),
            stream_running: Arc::new(AtomicBool::new(false)),
            #[cfg(target_os = "windows")]
            gpu_sampler: Arc::new(Mutex::new(GpuPdhSampler::new())),
            #[cfg(target_os = "windows")]
            nvapi_reader: Arc::new(Mutex::new(if has_nvidia_gpu {
                NvApiFanReader::new()
            } else {
                None
            })),
        }
    }
}

/// Mevcut durumdan tek bir SystemSnapshot üretir
#[allow(clippy::too_many_arguments)]
fn build_snapshot(
    system_arc: &Arc<Mutex<System>>,
    os_version: &str,
    gpu_name: &str,
    gpus: &[GpuInfo],
    ram_details: &Option<RamDetails>,
    has_nvidia: bool,
    slow_cache_arc: &Arc<Mutex<SlowHardwareCache>>,
    force_slow: bool,
    #[cfg(target_os = "windows")] gpu_sampler: &Arc<Mutex<Option<GpuPdhSampler>>>,
    #[cfg(target_os = "windows")] nvapi_reader: &Arc<Mutex<Option<NvApiFanReader>>>,
) -> SystemSnapshot {
    let mut sys = system_arc.lock().unwrap_or_else(|e| e.into_inner());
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
    let (app_usage, system_gpu_percent) = collect_app_usage(
        &mut sys,
        cpu_cores,
        #[cfg(target_os = "windows")]
        gpu_sampler,
    );
    drop(sys);

    // Disk, monitör ve pil sorgularını yalnızca zorla istendiğinde veya 10 sn'de bir yenile
    let (disks, monitors, battery) = {
        let mut cache = slow_cache_arc.lock().unwrap_or_else(|e| e.into_inner());
        let expired = cache
            .last_refresh
            .map(|t| t.elapsed() >= Duration::from_secs(10))
            .unwrap_or(true);
        if force_slow || expired {
            cache.disks = collect_disks();
            cache.monitors = collect_monitors();
            cache.battery = collect_battery();
            cache.last_refresh = Some(Instant::now());
        }
        (
            cache.disks.clone(),
            cache.monitors.clone(),
            cache.battery.clone(),
        )
    };

    let mut sensors = query_sensor_sidecar(
        has_nvidia,
        #[cfg(target_os = "windows")]
        nvapi_reader,
    );
    // nvidia-smi / sidecar yoksa tüm GPU'larda (AMD, Intel, NVIDIA) Windows PDH kullanımını kullan
    if sensors.gpu_usage_percent.is_none() {
        sensors.gpu_usage_percent = system_gpu_percent;
    }

    SystemSnapshot {
        os_version: os_version.to_string(),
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
        battery,
        app_usage,
        sensors,
    }
}

/// Arayüzün anlık olarak sistem özeti istemesi için Tauri komutu
#[tauri::command]
pub fn get_system_snapshot(state: State<'_, HardwareState>) -> SystemSnapshot {
    build_snapshot(
        &state.system,
        &state.cached_os_version,
        &state.cached_gpu_name,
        &state.cached_gpus,
        &state.cached_ram_details,
        state.has_nvidia_gpu,
        &state.slow_cache,
        true,
        #[cfg(target_os = "windows")]
        &state.gpu_sampler,
        #[cfg(target_os = "windows")]
        &state.nvapi_reader,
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
        let os_version = Arc::clone(&state.cached_os_version);
        let gpu_name = Arc::clone(&state.cached_gpu_name);
        let gpus = Arc::clone(&state.cached_gpus);
        let ram_details = Arc::clone(&state.cached_ram_details);
        let has_nvidia = state.has_nvidia_gpu;
        let slow_cache = Arc::clone(&state.slow_cache);
        let interval_arc = Arc::clone(&state.polling_interval_ms);
        #[cfg(target_os = "windows")]
        let gpu_sampler = Arc::clone(&state.gpu_sampler);
        #[cfg(target_os = "windows")]
        let nvapi_reader = Arc::clone(&state.nvapi_reader);

        // Tokio worker havuzunu bloklamamak için adanmış işletim sistemi thread'i kullan
        let _ = std::thread::Builder::new()
            .name("optima-hw-poller".to_string())
            .spawn(move || loop {
                let wait_ms = interval_arc.load(Ordering::Relaxed);
                std::thread::sleep(Duration::from_millis(wait_ms));

                let snapshot = build_snapshot(
                    &system_arc,
                    &os_version,
                    &gpu_name,
                    &gpus,
                    &ram_details,
                    has_nvidia,
                    &slow_cache,
                    false,
                    #[cfg(target_os = "windows")]
                    &gpu_sampler,
                    #[cfg(target_os = "windows")]
                    &nvapi_reader,
                );
                let _ = app.emit("hardware-snapshot", snapshot);
            });
    }
}
