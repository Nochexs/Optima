// Optima-Setup: Optima.exe dosyasını doğrudan indirip NSIS penceresi olmadan kurar
use futures_util::StreamExt;
use reqwest::header::USER_AGENT;
use serde::Serialize;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter};

/// İndirme ilerlemesini arayüze bildiren event yükü
#[derive(Debug, Clone, Serialize)]
pub struct SetupProgress {
    pub downloaded: u64,
    pub total: u64,
}

/// Hedef klasöre yazma izni yoksa Win32 ShellExecuteExW (runas) ile gizlice klasör oluşturup Optima.exe kopyalar
#[cfg(target_os = "windows")]
fn copy_exe_elevated(src: &Path, target_dir: &Path, dst: &Path) -> Result<(), String> {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, WaitForSingleObject, INFINITE,
    };
    use windows_sys::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    let args = format!(
        "/c if not exist \"{}\" mkdir \"{}\" & copy /y \"{}\" \"{}\" >nul",
        target_dir.to_string_lossy(),
        target_dir.to_string_lossy(),
        src.to_string_lossy(),
        dst.to_string_lossy(),
    );

    let verb = to_wide("runas");
    let file = to_wide("cmd.exe");
    let params = to_wide(&args);

    let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
    info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
    info.fMask = SEE_MASK_NOCLOSEPROCESS;
    info.lpVerb = verb.as_ptr();
    info.lpFile = file.as_ptr();
    info.lpParameters = params.as_ptr();
    info.nShow = SW_HIDE;

    let ok = unsafe { ShellExecuteExW(&mut info) };
    if ok == 0 {
        return Err("Yönetici izni verilmedi veya kurulum başlatılamadı.".to_string());
    }

    let mut exit_code: u32 = 0;
    if !info.hProcess.is_null() {
        unsafe {
            WaitForSingleObject(info.hProcess, INFINITE);
            GetExitCodeProcess(info.hProcess, &mut exit_code);
            CloseHandle(info.hProcess);
        }
    }

    if exit_code != 0 {
        return Err(format!("Dosya kopyalama başarısız oldu (kod: {exit_code})."));
    }

    Ok(())
}

/// Optima.exe dosyasını %TEMP%\Optima.exe yoluna stream ederek indirir ve seçilen klasöre doğrudan kurar
#[tauri::command]
pub async fn download_and_install_optima(
    app: AppHandle,
    url: String,
    install_dir: String,
) -> Result<(), String> {
    let clean_dir = install_dir
        .trim()
        .trim_matches('"')
        .trim_end_matches(['\\', '/'])
        .to_string();

    if clean_dir.is_empty() {
        return Err("Geçerli bir kurulum klasörü seçilmedi.".to_string());
    }

    let client = reqwest::Client::builder()
        .user_agent("Optima-Setup/1.0")
        .build()
        .map_err(|e| format!("HTTP istemcisi oluşturulamadı: {e}"))?;

    let response = client
        .get(&url)
        .header(USER_AGENT, "Optima-Setup/1.0")
        .send()
        .await
        .map_err(|e| format!("Optima indirilemedi: {e}"))?;

    if !response.status().is_success() {
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(
                "Optima.exe henüz GitHub Releases üzerinde yayınlanmadı (HTTP 404). Supabase app_updates.download_url alanını kontrol edin.".to_string(),
            );
        }
        return Err(format!("İndirme başarısız (HTTP {})", response.status()));
    }

    let total = response.content_length().unwrap_or(0);
    let temp_exe = std::env::temp_dir().join("Optima.exe");

    {
        let file = File::create(&temp_exe)
            .map_err(|e| format!("Geçici dosya oluşturulamadı: {e}"))?;
        let mut writer = BufWriter::new(file);

        let mut downloaded: u64 = 0;
        let mut stream = response.bytes_stream();

        while let Some(chunk_result) = stream.next().await {
            let chunk = chunk_result.map_err(|e| format!("İndirme akışı kesildi: {e}"))?;
            writer
                .write_all(&chunk)
                .map_err(|e| format!("Dosya yazma hatası: {e}"))?;

            downloaded += chunk.len() as u64;
            let _ = app.emit("setup-progress", SetupProgress { downloaded, total });
        }

        writer
            .flush()
            .map_err(|e| format!("Dosya tamponu boşaltılamadı: {e}"))?;
    }

    let _ = app.emit("setup-installing", ());

    let target_dir = PathBuf::from(&clean_dir);
    let dst_exe = target_dir.join("Optima.exe");

    // Önce doğrudan kopyalamayı dene (yönetici gerektirmeyen klasörler için); izin yoksa UAC kullan
    let direct_copy = fs::create_dir_all(&target_dir)
        .and_then(|_| fs::copy(&temp_exe, &dst_exe).map(|_| ()));

    if direct_copy.is_err() {
        #[cfg(target_os = "windows")]
        {
            copy_exe_elevated(&temp_exe, &target_dir, &dst_exe)?;
        }
        #[cfg(not(target_os = "windows"))]
        {
            return Err("Hedef klasöre yazılamadı.".to_string());
        }
    }

    let _ = fs::remove_file(&temp_exe);
    Ok(())
}

/// Kurulum tamamlandıktan sonra seçilen klasördeki Optima.exe uygulamasını başlatır ve sihirbazı kapatır
#[tauri::command]
pub fn launch_installed_optima(app: AppHandle, install_dir: String) -> Result<(), String> {
    let exe_path = PathBuf::from(install_dir.trim().trim_matches('"')).join("Optima.exe");
    if !exe_path.exists() {
        return Err(format!("Optima.exe bulunamadı: {}", exe_path.display()));
    }

    Command::new(&exe_path)
        .spawn()
        .map_err(|e| format!("Optima başlatılamadı: {e}"))?;

    app.exit(0);
    Ok(())
}

/// Kurulum sihirbazını kapatır
#[tauri::command]
pub fn exit_setup(app: AppHandle) {
    app.exit(0);
}
