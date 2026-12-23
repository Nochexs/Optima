// Doğrudan Optima.exe indiren, NSIS arayüzü olmadan güncelleyip yeniden başlatan modül
use futures_util::StreamExt;
use reqwest::header::USER_AGENT;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{BufReader, BufWriter, Read, Write};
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

/// Çalışmakta olan Optima.exe dosyasının SHA-256 özetini (küçük harf hex) hesaplar
#[tauri::command]
pub fn get_current_exe_sha256() -> Result<String, String> {
    let exe_path =
        std::env::current_exe().map_err(|e| format!("Uygulama yolu alınamadı: {e}"))?;
    let file = File::open(&exe_path).map_err(|e| format!("Dosya açılamadı: {e}"))?;
    let mut reader = BufReader::new(file);
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];

    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("Dosya okunamadı: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }

    let digest = hasher.finalize();
    let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    Ok(hex)
}

#[derive(Debug, Deserialize)]
struct GithubAssetInfo {
    name: String,
    size: Option<u64>,
    digest: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GithubReleaseInfo {
    assets: Vec<GithubAssetInfo>,
}

/// GitHub Releases URL'sinden (owner, repo, tag, asset_name) ayrıştırır
fn parse_github_asset_url(download_url: &str) -> Option<(&str, &str, &str, &str)> {
    let stripped = download_url.strip_prefix("https://github.com/")?;
    let parts: Vec<&str> = stripped.split('/').collect();
    if parts.len() < 6 || parts[2] != "releases" || parts[3] != "download" {
        return None;
    }
    Some((parts[0], parts[1], parts[4], parts[5]))
}

/// GitHub Releases API üzerinden asset bilgisini (size + sha256 digest) tek JSON çağrısıyla çeker
async fn fetch_github_asset_info(download_url: &str) -> Result<Option<GithubAssetInfo>, String> {
    let Some((owner, repo, tag, asset_name)) = parse_github_asset_url(download_url) else {
        return Ok(None);
    };

    let api_url = format!("https://api.github.com/repos/{owner}/{repo}/releases/tags/{tag}");
    let client = reqwest::Client::builder()
        .user_agent("Optima-Updater/1.0")
        .build()
        .map_err(|e| format!("HTTP istemcisi oluşturulamadı: {e}"))?;

    let response = client
        .get(&api_url)
        .header(USER_AGENT, "Optima-Updater/1.0")
        .send()
        .await
        .map_err(|e| format!("GitHub sürüm bilgisi alınamadı: {e}"))?;

    if !response.status().is_success() {
        return Ok(None);
    }

    let body = response
        .text()
        .await
        .map_err(|e| format!("GitHub yanıtı okunamadı: {e}"))?;
    let release: GithubReleaseInfo = serde_json::from_str(&body)
        .map_err(|e| format!("GitHub yanıtı çözümlenemedi: {e}"))?;

    Ok(release
        .assets
        .into_iter()
        .find(|a| a.name.eq_ignore_ascii_case(asset_name)))
}

/// GitHub Releases API'den belirtilen sürümdeki Optima.exe dosyasının SHA-256 özetini çeker.
/// Böylece sürüm numarası değişmese bile (v1.0.0 hotfix) yeni derleme tek istekte anlaşılır.
#[tauri::command]
pub async fn get_remote_exe_sha256(download_url: String) -> Result<Option<String>, String> {
    let asset = fetch_github_asset_info(&download_url).await?;
    Ok(asset
        .and_then(|a| a.digest)
        .map(|d| d.strip_prefix("sha256:").unwrap_or(&d).to_lowercase()))
}

/// Uzak Optima.exe dosyasının gerçek byte boyutunu alır.
/// GitHub API rate limitine takılmamak için önce HEAD (Content-Length),
/// sonra Range: bytes=0-0 (Content-Range), son çare GitHub API kullanır.
#[tauri::command]
pub async fn get_update_file_size(url: String) -> Result<u64, String> {
    let client = reqwest::Client::builder()
        .user_agent("Optima-Updater/1.0")
        .build()
        .map_err(|e| format!("HTTP istemcisi oluşturulamadı: {e}"))?;

    // 1. Doğrudan HEAD isteği (en hızlı, rate limit yok)
    if let Ok(response) = client
        .head(&url)
        .header(USER_AGENT, "Optima-Updater/1.0")
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .send()
        .await
    {
        if response.status().is_success() {
            if let Some(len) = response
                .headers()
                .get(reqwest::header::CONTENT_LENGTH)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.parse::<u64>().ok())
                .filter(|&n| n > 0)
            {
                return Ok(len);
            }
            if let Some(len) = response.content_length().filter(|&n| n > 0) {
                return Ok(len);
            }
        }
    }

    // 2. Yedek: 1 byte Range isteği ile Content-Range başlığından toplam boyutu oku
    if let Ok(response) = client
        .get(&url)
        .header(USER_AGENT, "Optima-Updater/1.0")
        .header(reqwest::header::RANGE, "bytes=0-0")
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .send()
        .await
    {
        if let Some(total) = response
            .headers()
            .get(reqwest::header::CONTENT_RANGE)
            .and_then(|v| v.to_str().ok())
            .and_then(|cr| cr.rsplit('/').next())
            .and_then(|s| s.trim().parse::<u64>().ok())
            .filter(|&n| n > 0)
        {
            return Ok(total);
        }
    }

    // 3. Son çare: GitHub Releases API `size` alanı
    if let Ok(Some(asset)) = fetch_github_asset_info(&url).await {
        if let Some(size) = asset.size.filter(|&n| n > 0) {
            return Ok(size);
        }
    }

    Err("Dosya boyutu alınamadı.".to_string())
}

/// Yeni Optima.exe dosyasını %TEMP%\optima_new.exe yoluna stream ederek indirir,
/// eski çalışan dosyanın üzerine sessizce yazar, uygulamayı kapatıp yenisini otomatik başlatır.
#[tauri::command]
pub async fn download_and_run_update(app: AppHandle, url: String) -> Result<(), String> {
    // Canlı testte (npm run tauri dev) debug binary'sinin eski release ile ezilmesini engelle
    if cfg!(debug_assertions) {
        return Err(
            "Geliştirme (DEV) modunda kendini güncelleme güvenlik nedeniyle devre dışıdır.".to_string(),
        );
    }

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
