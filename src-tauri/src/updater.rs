// Özel uygulama içi güncelleme modülü (Supabase + GitHub Releases)
use futures_util::StreamExt;
use reqwest::header::USER_AGENT;
use serde::Serialize;
use std::fs::File;
use std::io::{BufWriter, Write};
#[cfg(not(target_os = "windows"))]
use std::process::Command;
use tauri::{AppHandle, Emitter};

/// İndirme ilerlemesi için arayüze yayınlanan event verisi
#[derive(Debug, Clone, Serialize)]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: u64,
}

/// Cargo.toml içindeki güncel uygulama sürümünü döndürür
#[tauri::command]
pub fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// HTTP HEAD isteğiyle uzak kurulum dosyasının gerçek byte boyutunu alır
#[tauri::command]
pub async fn get_update_file_size(url: String) -> Result<u64, String> {
    let client = reqwest::Client::builder()
        .user_agent("Optima-Updater/1.0")
        .build()
        .map_err(|e| format!("HTTP istemcisi oluşturulamadı: {e}"))?;

    let response = client
        .head(&url)
        .header(USER_AGENT, "Optima-Updater/1.0")
        .send()
        .await
        .map_err(|e| format!("Dosya boyutu alınamadı: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("Sunucu hata döndürdü: {}", response.status()));
    }

    // Önce reqwest content_length(), yoksa ham Content-Length başlığını dene
    if let Some(len) = response.content_length() {
        return Ok(len);
    }

    response
        .headers()
        .get(reqwest::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .ok_or_else(|| "Content-Length başlığı bulunamadı.".to_string())
}

/// Güncelleme kurulum dosyasını %TEMP%\optima_update_setup.exe yoluna stream ederek indirir,
/// her parçada "update-progress" event'i yayınlar, bitince çalıştırıp uygulamayı kapatır.
#[tauri::command]
pub async fn download_and_run_update(app: AppHandle, url: String) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .user_agent("Optima-Updater/1.0")
        .build()
        .map_err(|e| format!("HTTP istemcisi oluşturulamadı: {e}"))?;

    let response = client
        .get(&url)
        .header(USER_AGENT, "Optima-Updater/1.0")
        .send()
        .await
        .map_err(|e| format!("Güncelleme indirilemedi: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("İndirme başarısız (HTTP {})", response.status()));
    }

    let total = response.content_length().unwrap_or(0);
    let temp_path = std::env::temp_dir().join("optima_update_setup.exe");

    // Dosya tanıtıcısının çalıştırma öncesi kapanması için ayrı blokta yaz
    {
        let file = File::create(&temp_path)
            .map_err(|e| format!("Geçici kurulum dosyası oluşturulamadı: {e}"))?;
        let mut writer = BufWriter::new(file);

        let mut downloaded: u64 = 0;
        let mut stream = response.bytes_stream();

        while let Some(chunk_result) = stream.next().await {
            let chunk = chunk_result.map_err(|e| format!("İndirme akışı kesildi: {e}"))?;
            writer
                .write_all(&chunk)
                .map_err(|e| format!("Dosyaya yazma hatası: {e}"))?;

            downloaded += chunk.len() as u64;

            // Arayüzdeki ilerleme çubuğunu güncelle
            let _ = app.emit(
                "update-progress",
                UpdateProgress { downloaded, total },
            );
        }

        writer
            .flush()
            .map_err(|e| format!("Dosya tamponu boşaltılamadı: {e}"))?;
    }

    // perMachine NSIS paketi yönetici izni istediği için PowerShell kullanmadan doğrudan Win32 ShellExecuteW ile başlat
    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let verb: Vec<u16> = OsStr::new("runas").encode_wide().chain(Some(0)).collect();
        let file: Vec<u16> = temp_path
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect();

        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };

        if (result as isize) <= 32 {
            return Err("Yönetici izni verilmedi veya güncelleme başlatılamadı.".to_string());
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        Command::new(&temp_path)
            .spawn()
            .map_err(|e| format!("Güncelleme kurulumu başlatılamadı: {e}"))?;
    }

    app.exit(0);
    Ok(())
}
