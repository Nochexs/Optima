// Sistem bilgisi, diskler, harici sidecar sensör okuma ve canlı veri akışı modülü
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use sysinfo::{DiskKind, Disks, System};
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

/// Sidecar'dan gelen tek bir diskin SMART sağlık verisi
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartDiskHealth {
    pub device: String,
    pub health_percent: Option<u8>,
    pub temp_c: Option<f32>,
    pub status: String,
}

/// Harici sensör sidecar'ının (sıcaklık, voltaj, SMART) döndürdüğü veri yapısı
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SensorSnapshot {
    pub status: String,
    pub cpu_temp_c: Option<f32>,
    pub gpu_temp_c: Option<f32>,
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
            cpu_voltage_v: None,
            smart_disks: Vec::new(),
        }
    }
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
    pub gpu_name: String,
    pub disks: Vec<DiskInfo>,
    pub sensors: SensorSnapshot,
}

/// Kalıcı sistem örneği ve canlı akış kontrol durumu
pub struct HardwareState {
    pub system: Arc<Mutex<System>>,
    pub cached_gpu_name: Arc<String>,
    pub polling_interval_ms: Arc<AtomicU64>,
    pub stream_running: Arc<AtomicBool>,
}

impl HardwareState {
    pub fn new() -> Self {
        let mut sys = System::new_all();
        sys.refresh_all();

        Self {
            system: Arc::new(Mutex::new(sys)),
            cached_gpu_name: Arc::new(detect_gpu_name()),
            polling_interval_ms: Arc::new(AtomicU64::new(2000)),
            stream_running: Arc::new(AtomicBool::new(false)),
        }
    }
}

/// Windows üzerinde bir kez GPU adını okur (bulunamazsa güvenli varsayılan döner)
fn detect_gpu_name() -> String {
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "(Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name)",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        if let Ok(out) = output {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !text.is_empty() {
                    return text;
                }
            }
        }
    }

    "Bilinmeyen GPU".to_string()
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

/// Sidecar yoksa NVIDIA GPU sıcaklığını nvidia-smi üzerinden sessizce okumayı dener
fn read_nvidia_gpu_temp() -> Option<f32> {
    #[cfg(target_os = "windows")]
    {
        let output = Command::new("nvidia-smi")
            .args([
                "--query-gpu=temperature.gpu",
                "--format=csv,noheader,nounits",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .ok()?;

        if !output.status.success() {
            return None;
        }

        let text = String::from_utf8_lossy(&output.stdout);
        return text.lines().next()?.trim().parse::<f32>().ok();
    }

    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

/// Yerel Windows WMI / LibreHardwareMonitor üzerinden CPU sıcaklığı, voltajı ve disk sağlığını okur
fn read_native_wmi_sensors(gpu_temp_c: Option<f32>) -> SensorSnapshot {
    #[cfg(target_os = "windows")]
    {
        // Tek bir PowerShell çağrısıyla voltaj, fiziksel disk sağlığı ve varsa LHM/OHM/ACPI CPU sıcaklığını topla
        let script = r#"
$res = @{
  cpuTempC = $null
  cpuVoltageV = $null
  smartDisks = @()
}

try {
  $v = (Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty CurrentVoltage)
  if ($v -and $v -gt 0) {
    $res.cpuVoltageV = [math]::Round(($v / 10.0), 3)
  }
} catch {}

foreach ($ns in @('root/LibreHardwareMonitor', 'root/OpenHardwareMonitor')) {
  if ($null -eq $res.cpuTempC) {
    try {
      $s = Get-CimInstance -Namespace $ns -ClassName Sensor -ErrorAction SilentlyContinue |
        Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'CPU Package|Tctl|Tdie|Core \(Tctl' } |
        Select-Object -First 1
      if ($s -and $null -ne $s.Value) {
        $res.cpuTempC = [math]::Round([double]$s.Value, 1)
      }
    } catch {}
  }
}

if ($null -eq $res.cpuTempC) {
  try {
    $tz = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue |
      Select-Object -First 1 -ExpandProperty CurrentTemperature
    if ($tz -and $tz -gt 2732) {
      $res.cpuTempC = [math]::Round(($tz / 10.0) - 273.15, 1)
    }
  } catch {}
}

try {
  $disks = Get-PhysicalDisk -ErrorAction SilentlyContinue
  foreach ($d in $disks) {
    $res.smartDisks += @{
      device = "$($d.FriendlyName) ($($d.MediaType))"
      healthPercent = $null
      tempC = $null
      status = [string]$d.HealthStatus
    }
  }
} catch {}

$res | ConvertTo-Json -Compress -Depth 4
"#;

        if let Ok(output) = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            if output.status.success() {
                let raw = String::from_utf8_lossy(&output.stdout);
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct NativePayload {
                    cpu_temp_c: Option<f32>,
                    cpu_voltage_v: Option<f32>,
                    #[serde(default)]
                    smart_disks: Vec<SmartDiskHealth>,
                }

                if let Ok(mut parsed) = serde_json::from_str::<NativePayload>(raw.trim()) {
                    // PowerShell çıktısı OEM kod sayfasında geldiği için Türkçe çeviriyi Rust'ta UTF-8 yap
                    for disk in &mut parsed.smart_disks {
                        if disk.status.eq_ignore_ascii_case("Healthy") {
                            disk.status = "Sağlıklı".to_string();
                        } else if disk.status.eq_ignore_ascii_case("Warning") {
                            disk.status = "Uyarı".to_string();
                        } else if disk.status.eq_ignore_ascii_case("Unhealthy") {
                            disk.status = "Riskli".to_string();
                        }
                    }
                    let has_any = gpu_temp_c.is_some()
                        || parsed.cpu_temp_c.is_some()
                        || parsed.cpu_voltage_v.is_some()
                        || !parsed.smart_disks.is_empty();

                    return SensorSnapshot {
                        status: if has_any {
                            "partial_native".to_string()
                        } else {
                            "sidecar_unavailable".to_string()
                        },
                        cpu_temp_c: parsed.cpu_temp_c,
                        gpu_temp_c,
                        cpu_voltage_v: parsed.cpu_voltage_v,
                        smart_disks: parsed.smart_disks,
                    };
                }
            }
        }
    }

    if let Some(gpu_temp) = gpu_temp_c {
        return SensorSnapshot {
            status: "partial_native".to_string(),
            cpu_temp_c: None,
            gpu_temp_c: Some(gpu_temp),
            cpu_voltage_v: None,
            smart_disks: Vec::new(),
        };
    }

    SensorSnapshot::unavailable("sidecar_unavailable")
}

/// Hafif harici sidecar .exe ile stdin/stdout JSON protokolü üzerinden sensör verisi okur.
/// Sidecar yoksa veya hata verirse çökmeden nvidia-smi + Windows WMI fallback döndürür.
fn query_sensor_sidecar() -> SensorSnapshot {
    let Some(sidecar_path) = locate_sensor_sidecar() else {
        let gpu_temp = read_nvidia_gpu_temp();
        return read_native_wmi_sensors(gpu_temp);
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

    // Sidecar'a tek satırlık JSON okuma isteği gönder
    if let Some(mut stdin) = child.stdin.take() {
        let _ = writeln!(stdin, r#"{{"cmd":"read"}}"#);
    }

    // Stdout üzerinden tek satırlık JSON yanıtını oku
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

/// Bağlı disklerin kapasite ve kullanım özetini toplar
fn collect_disks() -> Vec<DiskInfo> {
    let disks = Disks::new_with_refreshed_list();
    let bytes_per_gb = 1024.0 * 1024.0 * 1024.0;

    disks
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
        .collect()
}

/// Mevcut durumdan tek bir SystemSnapshot üretir
fn build_snapshot(system_arc: &Arc<Mutex<System>>, gpu_name: &str) -> SystemSnapshot {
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
    drop(sys);

    let os_version = System::long_os_version().unwrap_or_else(|| "Windows".to_string());
    let disks = collect_disks();
    let sensors = query_sensor_sidecar();

    SystemSnapshot {
        os_version,
        cpu_name,
        cpu_physical_cores,
        cpu_cores,
        cpu_usage_percent,
        ram_total_gb,
        ram_used_gb,
        gpu_name: gpu_name.to_string(),
        disks,
        sensors,
    }
}

/// Arayüzün anlık olarak sistem özeti istemesi için Tauri komutu
#[tauri::command]
pub fn get_system_snapshot(state: State<'_, HardwareState>) -> SystemSnapshot {
    build_snapshot(&state.system, &state.cached_gpu_name)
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

    // Arka plan akışı henüz başlamadıysa tek bir hafif döngü başlat
    if state
        .stream_running
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_ok()
    {
        let system_arc = Arc::clone(&state.system);
        let gpu_name = Arc::clone(&state.cached_gpu_name);
        let interval_arc = Arc::clone(&state.polling_interval_ms);

        tauri::async_runtime::spawn(async move {
            loop {
                let wait_ms = interval_arc.load(Ordering::Relaxed);
                std::thread::sleep(Duration::from_millis(wait_ms));

                let snapshot = build_snapshot(&system_arc, &gpu_name);
                let _ = app.emit("hardware-snapshot", snapshot);
            }
        });
    }
}
