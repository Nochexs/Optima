// Sistem özelliklerine göre kendini otomatik ayarlayan, çökme korumalı CPU/RAM/Disk benchmark motoru
use serde::Serialize;
use std::fs::{self, File};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

/// Benchmark çalışma ve iptal kontrol durumu
pub struct BenchmarkState {
    pub running: Arc<AtomicBool>,
    pub cancel: Arc<AtomicBool>,
}

impl BenchmarkState {
    pub fn new() -> Self {
        Self {
            running: Arc::new(AtomicBool::new(false)),
            cancel: Arc::new(AtomicBool::new(false)),
        }
    }
}

/// Arayüze gönderilen anlık ilerleme olayı
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchmarkProgress {
    pub stage: String,
    pub percent: u8,
}

/// Tek bir disk bölümünün benchmark sonucu
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskBenchResult {
    pub mount_point: String,
    pub name: String,
    pub kind: String,
    pub write_mb_s: f64,
    pub read_mb_s: f64,
    pub score: u32,
    pub file_mb: usize,
}

/// Rust tarafında ölçülen CPU / RAM / Disk sonucu (GPU Three.js tarafında eklenir)
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemBenchResult {
    pub profile_label: String,
    pub cpu_single_score: u32,
    pub cpu_single_ops_per_sec: f64,
    pub cpu_multi_score: u32,
    pub cpu_multi_ops_per_sec: f64,
    pub cpu_threads_used: usize,
    pub ram_score: u32,
    pub ram_bandwidth_gb_s: f64,
    pub ram_buffer_mb: usize,
    pub disk_score: u32,
    pub disk_write_mb_s: f64,
    pub disk_read_mb_s: f64,
    pub disk_file_mb: usize,
    pub disk_results: Vec<DiskBenchResult>,
    pub duration_sec: f64,
    pub completed_at: String,
}

/// Tek bir deterministik hesaplama bloğu (CPU testi)
#[inline(never)]
fn cpu_work_chunk(seed: u64) -> u64 {
    let mut x = seed ^ 0x9E37_79B9_7F4A_7C15;
    let mut f = (seed as f64) * 0.000_13 + 1.0001;
    for i in 0..25_000u64 {
        x = x.wrapping_mul(6364136223846793005).wrapping_add(i | 1);
        x ^= x >> 27;
        f = (f * 1.000_003_7).sqrt() + ((x & 0xFF) as f64) * 0.001;
    }
    x ^ (f as u64)
}

fn run_cpu_single(duration: Duration, cancel: &AtomicBool) -> f64 {
    let start = Instant::now();
    let mut ops: u64 = 0;
    let mut acc: u64 = 0;

    while start.elapsed() < duration && !cancel.load(Ordering::Relaxed) {
        acc = acc.wrapping_add(cpu_work_chunk(ops));
        ops += 1;
    }
    std::hint::black_box(acc);

    let secs = start.elapsed().as_secs_f64().max(0.05);
    ops as f64 / secs
}

fn run_cpu_multi(threads: usize, duration: Duration, cancel: &Arc<AtomicBool>) -> f64 {
    let start = Instant::now();
    let mut handles = Vec::with_capacity(threads);

    for t in 0..threads {
        let cancel_flag = Arc::clone(cancel);
        handles.push(thread::spawn(move || {
            let mut ops: u64 = 0;
            let mut acc: u64 = (t as u64) << 16;
            let t_start = Instant::now();
            while t_start.elapsed() < duration && !cancel_flag.load(Ordering::Relaxed) {
                acc = acc.wrapping_add(cpu_work_chunk(acc ^ ops));
                ops += 1;
            }
            std::hint::black_box(acc);
            ops
        }));
    }

    let mut total_ops: u64 = 0;
    for handle in handles {
        if let Ok(ops) = handle.join() {
            total_ops += ops;
        }
    }

    let secs = start.elapsed().as_secs_f64().max(0.05);
    total_ops as f64 / secs
}

/// Sistemin boş ve toplam RAM miktarına göre SIMD memcpy ile gerçek DRAM bant genişliği testi (GB/s)
/// copy_nonoverlapping hem debug (tauri dev) hem release modda gerçek bellek hızını ölçer.
fn run_ram_bandwidth(buffer_mb: usize, cancel: &AtomicBool) -> f64 {
    let half_mb = (buffer_mb / 2).max(64);
    let bytes = half_mb * 1024 * 1024;
    let mut src = vec![0x5Au8; bytes];
    let mut dst = vec![0x00u8; bytes];
    let passes = if half_mb >= 256 { 8usize } else { 10usize };

    // Sayfaları önceden belleğe bağla (page-fault süresini ölçümden çıkar)
    unsafe {
        std::ptr::copy_nonoverlapping(src.as_ptr(), dst.as_mut_ptr(), bytes);
    }

    let start = Instant::now();
    for pass in 0..passes {
        if cancel.load(Ordering::Relaxed) {
            break;
        }
        // Çift yönlü memcpy: her geçişte gerçek okuma + yazma (2 * bytes) yapılır
        src[0] = pass as u8;
        unsafe {
            std::ptr::copy_nonoverlapping(src.as_ptr(), dst.as_mut_ptr(), bytes);
        }
        std::hint::black_box(dst[pass & 0xFF]);
        dst[bytes - 1] = pass as u8;
        unsafe {
            std::ptr::copy_nonoverlapping(dst.as_ptr(), src.as_mut_ptr(), bytes);
        }
        std::hint::black_box(src[bytes - 1]);
    }

    let secs = start.elapsed().as_secs_f64().max(0.005);
    // Her geçişte 2 kopyalama × (1 okuma + 1 yazma)
    let total_gb = (bytes as f64 * 4.0 * passes as f64) / (1024.0 * 1024.0 * 1024.0);
    total_gb / secs
}

/// Belirtilen yolda geçici dosyayla gerçek disk yazma ve okuma testi (bitince hemen silinir)
/// Windows'ta okuma aşamasında OS page cache'i atlamak için FILE_FLAG_NO_BUFFERING kullanılır.
fn run_single_disk_test(
    path: &std::path::Path,
    file_mb: usize,
    cancel: &AtomicBool,
) -> Option<(f64, f64)> {
    let mut file = match File::create(path) {
        Ok(f) => f,
        Err(_) => return None,
    };

    let block_mb = 4usize.min(file_mb.max(1));
    let chunk_len = block_mb * 1024 * 1024;
    let chunk: Vec<u8> = (0..chunk_len)
        .map(|i| ((i * 31 + 17) & 0xFF) as u8)
        .collect();

    let write_start = Instant::now();
    let mut wrote_bytes = 0usize;
    let total_bytes = file_mb * 1024 * 1024;
    while wrote_bytes < total_bytes && !cancel.load(Ordering::Relaxed) {
        let remaining = total_bytes - wrote_bytes;
        let to_write = remaining.min(chunk.len());
        if file.write_all(&chunk[..to_write]).is_ok() {
            wrote_bytes += to_write;
        } else {
            break;
        }
    }
    let _ = file.sync_all();
    drop(file);

    if wrote_bytes == 0 {
        let _ = fs::remove_file(path);
        return None;
    }

    let write_secs = write_start.elapsed().as_secs_f64().max(0.005);
    let write_mb_s = (wrote_bytes as f64 / (1024.0 * 1024.0)) / write_secs;

    // FILE_FLAG_NO_BUFFERING için 4096-byte hizalı tampon (hem adres hem boyut)
    #[repr(C, align(4096))]
    #[derive(Clone, Copy)]
    struct AlignedPage([u8; 4096]);

    let page_count = (chunk_len / 4096).max(1);
    let mut aligned_buf: Vec<AlignedPage> = vec![AlignedPage([0u8; 4096]); page_count];
    let read_buf: &mut [u8] = unsafe {
        std::slice::from_raw_parts_mut(aligned_buf.as_mut_ptr() as *mut u8, page_count * 4096)
    };

    let open_for_read = || -> std::io::Result<File> {
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::fs::OpenOptionsExt;
            const FILE_FLAG_NO_BUFFERING: u32 = 0x2000_0000;
            fs::OpenOptions::new()
                .read(true)
                .custom_flags(FILE_FLAG_NO_BUFFERING)
                .open(path)
                .or_else(|_| File::open(path))
        }
        #[cfg(not(target_os = "windows"))]
        {
            File::open(path)
        }
    };

    let read_start = Instant::now();
    let mut read_bytes = 0usize;
    if !cancel.load(Ordering::Relaxed) {
        if let Ok(mut read_file) = open_for_read() {
            loop {
                if cancel.load(Ordering::Relaxed) {
                    break;
                }
                match read_file.read(read_buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        std::hint::black_box(read_buf[n.saturating_sub(1)]);
                        read_bytes += n;
                    }
                    Err(_) => break,
                }
            }
        }
    }
    let read_secs = read_start.elapsed().as_secs_f64().max(0.005);
    let read_mb_s = (read_bytes as f64 / (1024.0 * 1024.0)) / read_secs;

    let _ = fs::remove_file(path);
    Some((write_mb_s, read_mb_s))
}

fn drive_prefix(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        Some(s[..2].to_ascii_uppercase())
    } else {
        None
    }
}

/// Sistemdeki tüm uygun sürücüleri sırayla (C: önce, sonra alfabetik) test eder
fn run_all_disks_test(
    default_file_mb: usize,
    cancel: &AtomicBool,
    on_progress: impl Fn(u8),
) -> Vec<DiskBenchResult> {
    struct DiskEntry {
        mount_point: String,
        upper_mount: String,
        name: String,
        kind: String,
        available_space: u64,
    }

    let disks = sysinfo::Disks::new_with_refreshed_list();
    let mut entries: Vec<DiskEntry> = disks
        .list()
        .iter()
        .map(|disk| {
            let mount_point = disk.mount_point().to_string_lossy().to_string();
            let upper_mount = mount_point.to_ascii_uppercase();
            let kind = if crate::hardware::is_nvme_mount_point(&mount_point) {
                "NVMe SSD"
            } else {
                match disk.kind() {
                    sysinfo::DiskKind::SSD => "SSD",
                    sysinfo::DiskKind::HDD => "HDD",
                    sysinfo::DiskKind::Unknown(_) => "Diğer",
                }
            }
            .to_string();

            DiskEntry {
                mount_point,
                upper_mount,
                name: disk.name().to_string_lossy().to_string(),
                kind,
                available_space: disk.available_space(),
            }
        })
        .collect();

    // C: her zaman en başta, ardından kalan sürücüler alfabetik sırada
    entries.sort_by(|a, b| {
        let a_is_c = a.upper_mount.starts_with("C:");
        let b_is_c = b.upper_mount.starts_with("C:");
        match (a_is_c, b_is_c) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => a.upper_mount.cmp(&b.upper_mount),
        }
    });

    // Büyük harf mount point'e göre tekilleştir
    let mut seen = std::collections::HashSet::new();
    entries.retain(|d| seen.insert(d.upper_mount.clone()));

    let temp_dir = std::env::temp_dir();
    let temp_prefix = drive_prefix(&temp_dir.to_string_lossy());
    let temp_file_name = format!("optima_bench_{}.tmp", std::process::id());

    let multi_min_space = (128u64 + 256u64) * 1024 * 1024;
    let eligible_count = entries
        .iter()
        .filter(|d| d.available_space >= multi_min_space)
        .count();

    let per_disk_mb = if eligible_count > 1 {
        128
    } else {
        default_file_mb
    };
    let required_space = ((per_disk_mb as u64) + 256u64) * 1024 * 1024;

    let eligible: Vec<&DiskEntry> = entries
        .iter()
        .filter(|d| d.available_space >= required_space)
        .collect();

    let mut results: Vec<DiskBenchResult> = Vec::new();
    let total = eligible.len();

    for (idx, disk) in eligible.iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            break;
        }

        let pct = 64u8 + ((idx as u64 * 14) / total.max(1) as u64) as u8;
        on_progress(pct.min(78));

        let matches_temp = match (&temp_prefix, drive_prefix(&disk.mount_point)) {
            (Some(tp), Some(dp)) => tp == &dp,
            _ => false,
        };
        let path = if matches_temp {
            temp_dir.join(&temp_file_name)
        } else {
            std::path::PathBuf::from(&disk.mount_point).join(&temp_file_name)
        };

        if let Some((w, r)) = run_single_disk_test(&path, per_disk_mb, cancel) {
            if cancel.load(Ordering::Relaxed) {
                break;
            }
            let write_mb_s = w.round();
            let read_mb_s = r.round();
            results.push(DiskBenchResult {
                mount_point: disk.mount_point.clone(),
                name: disk.name.clone(),
                kind: disk.kind.clone(),
                write_mb_s,
                read_mb_s,
                score: clamp_score((w + r) / 2.0, 2500.0),
                file_mb: per_disk_mb,
            });
        }
    }

    if results.is_empty() && !cancel.load(Ordering::Relaxed) {
        on_progress(68);
        let fallback_path = temp_dir.join(&temp_file_name);
        if let Some((w, r)) = run_single_disk_test(&fallback_path, default_file_mb, cancel) {
            if !cancel.load(Ordering::Relaxed) {
                let matched = entries.iter().find(|d| {
                    match (&temp_prefix, drive_prefix(&d.mount_point)) {
                        (Some(tp), Some(dp)) => tp == &dp,
                        _ => false,
                    }
                });
                let (mount_point, name, kind) = if let Some(d) = matched {
                    (d.mount_point.clone(), d.name.clone(), d.kind.clone())
                } else {
                    let mp = temp_prefix
                        .as_ref()
                        .map(|p| format!("{p}\\"))
                        .unwrap_or_else(|| temp_dir.to_string_lossy().to_string());
                    let k = if crate::hardware::is_nvme_mount_point(&mp) {
                        "NVMe SSD".to_string()
                    } else {
                        "Diğer".to_string()
                    };
                    (mp, String::new(), k)
                };
                results.push(DiskBenchResult {
                    mount_point,
                    name,
                    kind,
                    write_mb_s: w.round(),
                    read_mb_s: r.round(),
                    score: clamp_score((w + r) / 2.0, 2500.0),
                    file_mb: default_file_mb,
                });
            }
        }
    }

    results
}

fn clamp_score(value: f64, reference: f64) -> u32 {
    if reference <= 0.0 || !value.is_finite() {
        return 0;
    }
    let pct = (value / reference) * 100.0;
    pct.round().clamp(5.0, 100.0) as u32
}

/// Tüm sistemlerde karşılaştırılabilir, adil ve sabit standart benchmark profili
fn standard_profile() -> (String, usize, usize, usize, u64, u64) {
    let logical_cores = thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);

    // Her bilgisayarda aynı iş yükü: gerçek karşılaştırılabilir sonuç
    (
        "standard_unified".to_string(),
        logical_cores.max(1),
        512,
        256,
        2500,
        3500,
    )
}

/// Aktif benchmark testini güvenli şekilde iptal eder
#[tauri::command]
pub fn cancel_system_benchmark(state: State<'_, BenchmarkState>) {
    state.cancel.store(true, Ordering::Relaxed);
}

/// Sistem özelliklerine göre otomatik ölçeklenen CPU/RAM/Disk benchmark'ını çalıştırır
#[tauri::command]
pub async fn run_system_benchmark(
    app: AppHandle,
    state: State<'_, BenchmarkState>,
) -> Result<SystemBenchResult, String> {
    if state
        .running
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Zaten çalışan bir benchmark testi var.".to_string());
    }

    state.cancel.store(false, Ordering::Relaxed);
    let running = Arc::clone(&state.running);
    let cancel = Arc::clone(&state.cancel);

    let (profile_label, threads, ram_mb, disk_mb, cpu_single_ms, cpu_multi_ms) =
        standard_profile();

    let handle = tauri::async_runtime::spawn_blocking(move || {
        let total_start = Instant::now();
        let emit = |stage: &str, percent: u8| {
            let _ = app.emit(
                "benchmark-progress",
                BenchmarkProgress {
                    stage: stage.to_string(),
                    percent,
                },
            );
        };

        emit("cpu_single", 10);
        let single_ops = run_cpu_single(Duration::from_millis(cpu_single_ms), &cancel);
        if cancel.load(Ordering::Relaxed) {
            running.store(false, Ordering::SeqCst);
            return Err("Test kullanıcı tarafından iptal edildi.".to_string());
        }

        emit("cpu_multi", 30);
        let multi_ops = run_cpu_multi(threads, Duration::from_millis(cpu_multi_ms), &cancel);
        if cancel.load(Ordering::Relaxed) {
            running.store(false, Ordering::SeqCst);
            return Err("Test kullanıcı tarafından iptal edildi.".to_string());
        }

        emit("ram", 52);
        let ram_gb_s = run_ram_bandwidth(ram_mb, &cancel);
        if cancel.load(Ordering::Relaxed) {
            running.store(false, Ordering::SeqCst);
            return Err("Test kullanıcı tarafından iptal edildi.".to_string());
        }

        let disk_results = run_all_disks_test(disk_mb, &cancel, |pct| emit("disk", pct));
        if cancel.load(Ordering::Relaxed) {
            running.store(false, Ordering::SeqCst);
            return Err("Test kullanıcı tarafından iptal edildi.".to_string());
        }

        emit("gpu", 80);
        running.store(false, Ordering::SeqCst);

        // Gerçek ölçümlere göre kalibre edilmiş referanslar (Ryzen 5 7500F ≈ 65/100)
        let cpu_single_score = clamp_score(single_ops, 8450.0);
        let cpu_multi_score = clamp_score(multi_ops, 49000.0);
        let ram_score = clamp_score(ram_gb_s, 56.0);
        let (disk_score, disk_write_mb_s, disk_read_mb_s, disk_file_mb) = disk_results
            .first()
            .map(|d| (d.score, d.write_mb_s, d.read_mb_s, d.file_mb))
            .unwrap_or((0, 0.0, 0.0, disk_mb));

        let now_sec = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);

        Ok(SystemBenchResult {
            profile_label,
            cpu_single_score,
            cpu_single_ops_per_sec: (single_ops * 10.0).round() / 10.0,
            cpu_multi_score,
            cpu_multi_ops_per_sec: (multi_ops * 10.0).round() / 10.0,
            cpu_threads_used: threads,
            ram_score,
            ram_bandwidth_gb_s: (ram_gb_s * 100.0).round() / 100.0,
            ram_buffer_mb: ram_mb,
            disk_score,
            disk_write_mb_s,
            disk_read_mb_s,
            disk_file_mb,
            disk_results,
            duration_sec: (total_start.elapsed().as_secs_f64() * 10.0).round() / 10.0,
            completed_at: now_sec.to_string(),
        })
    });

    match handle.await {
        Ok(res) => res,
        Err(err) => {
            state.running.store(false, Ordering::SeqCst);
            Err(format!("Benchmark hatası: {err}"))
        }
    }
}
