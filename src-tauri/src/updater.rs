// Doğrudan Optima.exe indiren, NSIS arayüzü olmadan güncelleyip yeniden başlatan modül
use futures_util::StreamExt;
use reqwest::header::USER_AGENT;
use serde::Serialize;
use std::fs::File;
use std::io::{BufWriter, Write};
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

/// HTTP HEAD isteğiyle uzak Optima.exe dosyasının gerçek byte boyutunu alır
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

/// Yeni Optima.exe dosyasını %TEMP%\optima_new.exe yoluna stream ederek indirir,
/// eski çalışan dosyanın üzerine sessizce yazar, uygulamayı kapatıp yenisini otomatik başlatır.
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
    let temp_dir = std::env::temp_dir();
    let new_exe_path = temp_dir.join("optima_new.exe");

    // Dosya tanıtıcısının kopyalama öncesi kapanması için ayrı blokta yaz
    {
        let file = File::create(&new_exe_path)
            .map_err(|e| format!("Geçici güncelleme dosyası oluşturulamadı: {e}"))?;
        let mut writer = BufWriter::new(file);

        let mut downloaded: u64 = 0;
        let mut stream = response.bytes_stream();

        while let Some(chunk_result) = stream.next().await {
            let chunk = chunk_result.map_err(|e| format!("İndirme akışı kesildi: {e}"))?;
            writer
                .write_all(&chunk)
                .map_err(|e| format!("Dosyaya yazma hatası: {e}"))?;

            downloaded += chunk.len() as u64;
            let _ = app.emit(
                "update-progress",
                UpdateProgress { downloaded, total },
            );
        }

        writer
            .flush()
            .map_err(|e| format!("Dosya tamponu boşaltılamadı: {e}"))?;
    }

    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;

        let current_exe = std::env::current_exe()
            .map_err(|e| format!("Mevcut uygulama yolu alınamadı: {e}"))?;
        let bat_path = temp_dir.join("optima_apply_update.bat");

        // Eski Optima.exe kapandıktan sonra yenisini yerine kopyalayıp yeniden başlatan küçük betik
        let bat_content = format!(
            "@echo off\r\n\
             ping -n 2 127.0.0.1 >nul\r\n\
             copy /y \"{src}\" \"{dst}\" >nul\r\n\
             if errorlevel 1 (\r\n\
               ping -n 3 127.0.0.1 >nul\r\n\
               copy /y \"{src}\" \"{dst}\" >nul\r\n\
             )\r\n\
             del /f /q \"{src}\" >nul 2>&1\r\n\
             start \"\" \"{dst}\"\r\n\
             del /f /q \"%~f0\" >nul 2>&1\r\n",
            src = new_exe_path.to_string_lossy(),
            dst = current_exe.to_string_lossy(),
        );

        std::fs::write(&bat_path, bat_content.as_bytes())
            .map_err(|e| format!("Güncelleme betiği oluşturulamadı: {e}"))?;

        // Program Files için UAC gerekebilir; doğrudan Win32 ShellExecuteW ile gizli çalıştır
        let current_dir_str = current_exe.to_string_lossy().to_lowercase();
        let needs_elevation = current_dir_str.contains("\\program files");
        let verb_str = if needs_elevation { "runas" } else { "open" };

        let verb: Vec<u16> = OsStr::new(verb_str).encode_wide().chain(Some(0)).collect();
        let file: Vec<u16> = bat_path.as_os_str().encode_wide().chain(Some(0)).collect();

        let result = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                file.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_HIDE,
            )
        };

        if (result as isize) <= 32 {
            return Err("Güncelleme başlatılamadı (yönetici izni verilmedi).".to_string());
        }
    }

    // Güncelleme betiği yeni Optima.exe'yi yerine koyup tekrar açacak
    app.exit(0);
    Ok(())
}
