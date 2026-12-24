// Optima ve WebView2 alt süreçlerinin kendi CPU, GPU (Windows PDH) ve RAM tüketimini ölçer
use super::types::AppUsage;
#[cfg(target_os = "windows")]
use std::sync::{Arc, Mutex};
use sysinfo::{Pid, ProcessesToUpdate, System};

/// Optima ve tüm WebView2 alt süreçlerinin gerçek GPU kullanımını (%) Windows PDH API ile ölçer
#[cfg(target_os = "windows")]
pub(super) struct GpuPdhSampler {
    query: isize,
    counter: isize,
    primed: bool,
}

#[cfg(target_os = "windows")]
unsafe impl Send for GpuPdhSampler {}

#[cfg(target_os = "windows")]
impl GpuPdhSampler {
    pub(super) fn new() -> Option<Self> {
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

    pub(super) fn sample_for_pids(&mut self, pids: &[u32]) -> Option<f32> {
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

/// Optima'nın kendi işlem CPU (%), GPU (%) ve RAM (MB) tüketimini ölçer
pub(super) fn collect_app_usage(
    sys: &mut System,
    cpu_cores: usize,
    #[cfg(target_os = "windows")] gpu_sampler: &Arc<Mutex<Option<GpuPdhSampler>>>,
) -> AppUsage {
    let self_pid = Pid::from_u32(std::process::id());
    sys.refresh_processes(ProcessesToUpdate::All, true);

    // Optima ve tüm WebView2 torun süreçlerini (GPU süreci dahil) topla
    let _tracked_pids = collect_descendant_pids(sys, self_pid);

    #[cfg(target_os = "windows")]
    let gpu_percent = gpu_sampler
        .lock()
        .ok()
        .and_then(|mut guard| guard.as_mut()?.sample_for_pids(&_tracked_pids));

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
