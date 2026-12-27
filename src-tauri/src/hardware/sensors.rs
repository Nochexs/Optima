// Sensör okuma: harici sidecar JSON protokolü, nvidia-smi ve önbellekli nvapi64.dll fan RPM okuyucu
use super::types::SensorSnapshot;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
#[cfg(target_os = "windows")]
use std::sync::{Arc, Mutex};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// nvapi64.dll tanıtıcısını ve fonksiyon işaretçilerini tek sefer yükleyip önbellekler
#[cfg(target_os = "windows")]
pub(super) struct NvApiFanReader {
    lib: windows_sys::Win32::Foundation::HMODULE,
    gpu_handle: *mut std::ffi::c_void,
    coolers_fn: Option<unsafe extern "C" fn(*mut std::ffi::c_void, *mut u8) -> i32>,
    tach_fn: Option<unsafe extern "C" fn(*mut std::ffi::c_void, *mut u32) -> i32>,
}

#[cfg(target_os = "windows")]
unsafe impl Send for NvApiFanReader {}

#[cfg(target_os = "windows")]
impl NvApiFanReader {
    // Doğrulanmış yapı boyutu: 40 byte başlık + 32 * 52 byte fan kaydı = 1704 byte
    const HDR_SIZE: usize = 40;
    const ITEM_SIZE: usize = 52;
    const TOTAL_SIZE: usize = Self::HDR_SIZE + 32 * Self::ITEM_SIZE;

    pub(super) fn new() -> Option<Self> {
        use windows_sys::Win32::Foundation::FreeLibrary;
        use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryA};

        type QueryInterfaceFn = unsafe extern "C" fn(u32) -> *const std::ffi::c_void;
        type NvApiInitFn = unsafe extern "C" fn() -> i32;
        type NvApiEnumGpusFn = unsafe extern "C" fn(*mut *mut std::ffi::c_void, *mut u32) -> i32;

        const ID_INITIALIZE: u32 = 0x0150_E828;
        const ID_ENUM_PHYSICAL_GPUS: u32 = 0xE5AC_921F;
        const ID_CLIENT_FAN_COOLERS_GET_STATUS: u32 = 0x35AE_D5E8;
        const ID_GPU_GET_TACH_READING: u32 = 0x5F60_8315;

        unsafe {
            let lib = LoadLibraryA(b"nvapi64.dll\0".as_ptr());
            if lib.is_null() {
                return None;
            }

            let init_ok = (|| -> Option<Self> {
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

                let cooler_ptr = query_interface(ID_CLIENT_FAN_COOLERS_GET_STATUS);
                let coolers_fn = if !cooler_ptr.is_null() {
                    Some(std::mem::transmute(cooler_ptr))
                } else {
                    None
                };

                let tach_ptr = query_interface(ID_GPU_GET_TACH_READING);
                let tach_fn = if !tach_ptr.is_null() {
                    Some(std::mem::transmute(tach_ptr))
                } else {
                    None
                };

                Some(Self {
                    lib,
                    gpu_handle: handles[0],
                    coolers_fn,
                    tach_fn,
                })
            })();

            if init_ok.is_none() {
                let _ = FreeLibrary(lib);
            }
            init_ok
        }
    }

    pub(super) fn read_rpm(&self) -> Option<u32> {
        unsafe {
            // 1. Modern NVIDIA (RTX 20/30/40/50) için ClientFanCoolersGetStatus
            if let Some(nv_coolers) = self.coolers_fn {
                let mut buf = [0u8; Self::TOTAL_SIZE];
                let ver: u32 = (Self::TOTAL_SIZE as u32) | (1u32 << 16);
                buf[0..4].copy_from_slice(&ver.to_le_bytes());

                if nv_coolers(self.gpu_handle, buf.as_mut_ptr()) == 0 {
                    let fan_count = u32::from_le_bytes([buf[4], buf[5], buf[6], buf[7]]) as usize;
                    if fan_count > 0 {
                        let limit = fan_count.min(32);
                        let mut sum_rpm: u64 = 0;
                        for i in 0..limit {
                            let off = Self::HDR_SIZE + i * Self::ITEM_SIZE;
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
            if let Some(nv_tach) = self.tach_fn {
                let mut rpm: u32 = 0;
                if nv_tach(self.gpu_handle, &mut rpm) == 0 {
                    return Some(rpm);
                }
            }

            None
        }
    }
}

#[cfg(target_os = "windows")]
impl Drop for NvApiFanReader {
    fn drop(&mut self) {
        unsafe {
            let _ = windows_sys::Win32::Foundation::FreeLibrary(self.lib);
        }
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

#[derive(Default)]
struct NvidiaGpuMetrics {
    temp_c: Option<f32>,
    fan_percent: Option<u8>,
    usage_percent: Option<f32>,
    mem_used_gb: Option<f64>,
    mem_total_gb: Option<f64>,
}

/// Sidecar yoksa NVIDIA GPU sıcaklık, fan hızı, kullanım (%) ve VRAM bilgisini tek nvidia-smi çağrısıyla okur
fn read_nvidia_gpu_metrics() -> NvidiaGpuMetrics {
    #[cfg(target_os = "windows")]
    {
        let output = match Command::new("nvidia-smi")
            .args([
                "--query-gpu=temperature.gpu,fan.speed,utilization.gpu,memory.used,memory.total",
                "--format=csv,noheader,nounits",
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        {
            Ok(o) if o.status.success() => o,
            _ => return NvidiaGpuMetrics::default(),
        };

        let text = String::from_utf8_lossy(&output.stdout);
        let Some(first_line) = text.lines().next() else {
            return NvidiaGpuMetrics::default();
        };
        let mut parts = first_line.split(',').map(|s| s.trim());
        let temp_c = parts.next().and_then(|s| s.parse::<f32>().ok());
        let fan_percent = parts
            .next()
            .and_then(|s| s.parse::<u8>().ok())
            .map(|v| v.min(100));
        let usage_percent = parts
            .next()
            .and_then(|s| s.parse::<f32>().ok())
            .map(|v| (v.clamp(0.0, 100.0) * 10.0).round() / 10.0);
        let mem_used_gb = parts
            .next()
            .and_then(|s| s.parse::<f64>().ok())
            .map(|mib| ((mib / 1024.0) * 10.0).round() / 10.0);
        let mem_total_gb = parts
            .next()
            .and_then(|s| s.parse::<f64>().ok())
            .map(|mib| ((mib / 1024.0) * 10.0).round() / 10.0);
        return NvidiaGpuMetrics {
            temp_c,
            fan_percent,
            usage_percent,
            mem_used_gb,
            mem_total_gb,
        };
    }

    #[cfg(not(target_os = "windows"))]
    {
        NvidiaGpuMetrics::default()
    }
}

/// Hafif harici sidecar .exe ile stdin/stdout JSON protokolü üzerinden sensör verisi okur
pub(super) fn query_sensor_sidecar(
    has_nvidia: bool,
    #[cfg(target_os = "windows")] nvapi_reader: &Arc<Mutex<Option<NvApiFanReader>>>,
) -> SensorSnapshot {
    let Some(sidecar_path) = locate_sensor_sidecar() else {
        if !has_nvidia {
            return SensorSnapshot::unavailable("sidecar_unavailable");
        }
        let metrics = read_nvidia_gpu_metrics();
        #[cfg(target_os = "windows")]
        let gpu_fan_rpm = nvapi_reader
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .as_ref()
            .and_then(|reader| reader.read_rpm());
        #[cfg(not(target_os = "windows"))]
        let gpu_fan_rpm: Option<u32> = None;
        if metrics.temp_c.is_some()
            || metrics.fan_percent.is_some()
            || gpu_fan_rpm.is_some()
            || metrics.usage_percent.is_some()
            || metrics.mem_total_gb.is_some()
        {
            return SensorSnapshot {
                status: "partial_native".to_string(),
                cpu_temp_c: None,
                gpu_temp_c: metrics.temp_c,
                gpu_fan_percent: metrics.fan_percent,
                gpu_fan_rpm,
                gpu_usage_percent: metrics.usage_percent,
                gpu_mem_used_gb: metrics.mem_used_gb,
                gpu_mem_total_gb: metrics.mem_total_gb,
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
