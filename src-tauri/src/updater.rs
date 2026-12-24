// Doğrudan Optima.exe indiren, doğrulayıp NSIS arayüzü olmadan güncelleyerek yeniden başlatan modül
use futures_util::StreamExt;
use reqwest::header::USER_AGENT;
use serde::Deserialize;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{BufWriter, Write};
use tauri::{AppHandle, Emitter};

const ALLOWED_UPDATE_PREFIX: &str = "https://github.com/Nochexs/Optima/releases/";
const MIN_UPDATE_EXE_BYTES: u64 = 1_000_000;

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

/// Güncelleme URL'sinin yalnızca resmi Optima GitHub Releases kaynağını işaret ettiğini doğrular
fn validate_update_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with(ALLOWED_UPDATE_PREFIX) {
        return Err("Yalnızca resmi Optima GitHub Releases bağlantıları kabul edilir.".to_string());
    }
    if trimmed.contains("..")
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
    {
        return Err("Geçersiz güncelleme bağlantısı tespit edildi.".to_string());
    }
    Ok(())
}

/// Windows batch (.bat) betiğine güvenli dosya yolu yazar; enjeksiyon karakterlerini reddeder
#[cfg(any(target_os = "windows", test))]
fn escape_bat_path(path: &str) -> Result<String, String> {
    if path.chars().any(|c| {
        matches!(c, '\r' | '\n' | '"' | '&' | '|' | '<' | '>' | '^')
    }) {
        return Err("Dosya yolu güncelleme betiği için güvensiz karakterler içeriyor.".to_string());
    }
    Ok(path.replace('%', "%%"))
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

/// CDN ve proxy önbelleğini atlamak için URL'ye benzersiz sorgu parametresi ekler
fn cache_busted_url(url: &str, attempt: u8) -> String {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let sep = if url.contains('?') { '&' } else { '?' };
    format!("{url}{sep}cb={ts}-{attempt}")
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
        .header(reqwest::header::CACHE_CONTROL, "no-cache, no-store")
        .header(reqwest::header::PRAGMA, "no-cache")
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

/// Uzak Optima.exe dosyasının gerçek byte boyutunu alır.
/// GitHub API rate limitine takılmamak için önce HEAD (Content-Length),
/// sonra Range: bytes=0-0 (Content-Range), son çare GitHub API kullanır.
#[tauri::command]
pub async fn get_update_file_size(url: String) -> Result<u64, String> {
    validate_update_url(&url)?;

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
/// PE başlığını ve SHA-256 özetini (önbellek atlamalı otomatik yeniden denemeyle) doğrular.
#[tauri::command]
pub async fn download_and_run_update(
    app: AppHandle,
    url: String,
    expected_sha256: Option<String>,
) -> Result<(), String> {
    // Canlı testte (npm run tauri dev) debug binary'sinin eski release ile ezilmesini engelle
    if cfg!(debug_assertions) {
        return Err(
            "Geliştirme (DEV) modunda kendini güncelleme güvenlik nedeniyle devre dışıdır.".to_string(),
        );
    }

    validate_update_url(&url)?;

    let client = reqwest::Client::builder()
        .user_agent("Optima-Updater/1.0")
        .build()
        .map_err(|e| format!("HTTP istemcisi oluşturulamadı: {e}"))?;

    let temp_dir = std::env::temp_dir();
    let new_exe_path = temp_dir.join("optima_new.exe");

    // Önce Supabase'den gelen beklenen SHA-256 değerini kullan; yoksa GitHub API digest'ine düş
    let normalized_expected = expected_sha256
        .map(|s| s.strip_prefix("sha256:").unwrap_or(&s).trim().to_lowercase())
        .filter(|s| s.len() == 64);

    let expected_hash = if normalized_expected.is_some() {
        normalized_expected
    } else if let Ok(Some(asset)) = fetch_github_asset_info(&url).await {
        asset
            .digest
            .map(|d| d.strip_prefix("sha256:").unwrap_or(&d).trim().to_lowercase())
            .filter(|d| d.len() == 64)
    } else {
        None
    };

    // CDN önbelleği kaynaklı geçici uyuşmazlıklara karşı en fazla 2 deneme (önbellek atlamalı)
    let mut verified = false;
    let mut last_computed = String::new();

    for attempt in 0..2u8 {
        let req_url = cache_busted_url(&url, attempt);
        let response = client
            .get(&req_url)
            .header(USER_AGENT, "Optima-Updater/1.0")
            .header(reqwest::header::CACHE_CONTROL, "no-cache, no-store")
            .header(reqwest::header::PRAGMA, "no-cache")
            .send()
            .await
            .map_err(|e| format!("Güncelleme indirilemedi: {e}"))?;

        if !response.status().is_success() {
            return Err(format!("İndirme başarısız (HTTP {})", response.status()));
        }

        let total = response.content_length().unwrap_or(0);
        let mut hasher = Sha256::new();
        let mut header_bytes = Vec::with_capacity(2);
        let mut downloaded: u64 = 0;

        // Dosya tanıtıcısının kopyalama/doğrulama öncesi kapanması için ayrı blokta yaz
        {
            let file = File::create(&new_exe_path)
                .map_err(|e| format!("Geçici güncelleme dosyası oluşturulamadı: {e}"))?;
            let mut writer = BufWriter::new(file);
            let mut stream = response.bytes_stream();

            while let Some(chunk_result) = stream.next().await {
                let chunk = match chunk_result {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = std::fs::remove_file(&new_exe_path);
                        return Err(format!("İndirme akışı kesildi: {e}"));
                    }
                };

                if header_bytes.len() < 2 {
                    let need = 2 - header_bytes.len();
                    let take = need.min(chunk.len());
                    header_bytes.extend_from_slice(&chunk[..take]);
                }

                hasher.update(&chunk);
                if let Err(e) = writer.write_all(&chunk) {
                    let _ = std::fs::remove_file(&new_exe_path);
                    return Err(format!("Dosyaya yazma hatası: {e}"));
                }

                downloaded += chunk.len() as u64;
                let _ = app.emit(
                    "update-progress",
                    UpdateProgress { downloaded, total },
                );
            }

            if let Err(e) = writer.flush() {
                let _ = std::fs::remove_file(&new_exe_path);
                return Err(format!("Dosya tamponu boşaltılamadı: {e}"));
            }
        }

        // Temel PE yürütülebilir dosya doğrulaması (MZ başlığı + minimum boyut)
        if header_bytes.as_slice() != b"MZ" || downloaded < MIN_UPDATE_EXE_BYTES {
            let _ = std::fs::remove_file(&new_exe_path);
            return Err("İndirilen dosya geçerli bir Optima.exe paketi değil.".to_string());
        }

        let computed_sha256: String = hasher
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        last_computed = computed_sha256.clone();

        match expected_hash.as_deref() {
            Some(expected) if expected != computed_sha256 => {
                let _ = std::fs::remove_file(&new_exe_path);
                if attempt == 0 {
                    // İlk deneme CDN önbelleğine takıldıysa kısa bekleme ile tekrar dene
                    std::thread::sleep(std::time::Duration::from_millis(450));
                    continue;
                }
            }
            _ => {
                verified = true;
                break;
            }
        }
    }

    if !verified {
        let exp_short = expected_hash
            .as_deref()
            .map(|s| &s[..s.len().min(8)])
            .unwrap_or("?");
        let got_short = &last_computed[..last_computed.len().min(8)];
        return Err(format!(
            "İndirilen dosyanın SHA-256 doğrulaması başarısız oldu (beklenen: {exp_short}, alınan: {got_short}). Lütfen uygulamayı kapatıp yeniden açarak tekrar deneyin."
        ));
    }

    #[cfg(target_os = "macos")]
    {
        let _ = std::fs::remove_file(&new_exe_path);
        return Err(
            "macOS üzerinde otomatik güncelleme için lütfen GitHub Releases sayfasından güncel .dmg paketini indirip kurun."
                .to_string(),
        );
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

        let safe_src = escape_bat_path(&new_exe_path.to_string_lossy())?;
        let safe_dst = escape_bat_path(&current_exe.to_string_lossy())?;

        // Eski Optima.exe kapandıktan sonra yenisini yerine kopyalayıp yeniden başlatan betik
        let bat_content = format!(
            "@echo off\r\n\
             chcp 65001 >nul\r\n\
             ping -n 2 127.0.0.1 >nul\r\n\
             copy /y \"{src}\" \"{dst}\" >nul\r\n\
             if errorlevel 1 (\r\n\
               ping -n 3 127.0.0.1 >nul\r\n\
               copy /y \"{src}\" \"{dst}\" >nul\r\n\
             )\r\n\
             del /f /q \"{src}\" >nul 2>&1\r\n\
             start \"\" \"{dst}\"\r\n\
             del /f /q \"%~f0\" >nul 2>&1\r\n",
            src = safe_src,
            dst = safe_dst,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_update_urls() {
        assert!(validate_update_url(
            "https://github.com/Nochexs/Optima/releases/download/v1.0.0/Optima.exe"
        )
        .is_ok());
        assert!(validate_update_url(
            "https://github.com/Nochexs/Optima/releases/latest/download/Optima.exe"
        )
        .is_ok());
        assert!(validate_update_url("https://evil.example/Optima.exe").is_err());
        assert!(validate_update_url("http://github.com/Nochexs/Optima/releases/latest").is_err());
        assert!(validate_update_url(
            "https://github.com/Nochexs/Optima/releases/../blob/main/Optima.exe"
        )
        .is_err());
    }

    #[test]
    fn parses_github_asset_url() {
        let parsed = parse_github_asset_url(
            "https://github.com/Nochexs/Optima/releases/download/v1.0.0/Optima.exe",
        );
        assert_eq!(parsed, Some(("Nochexs", "Optima", "v1.0.0", "Optima.exe")));
        assert_eq!(parse_github_asset_url("https://example.com/a.exe"), None);
    }

    #[test]
    fn escapes_bat_paths_safely() {
        assert_eq!(
            escape_bat_path(r"C:\Users\Çağrı\100%App\Optima.exe").unwrap(),
            r"C:\Users\Çağrı\100%%App\Optima.exe"
        );
        assert!(escape_bat_path(r"C:\bad&calc\Optima.exe").is_err());
        assert!(escape_bat_path("C:\\bad\ncalc\\Optima.exe").is_err());
        assert!(escape_bat_path("C:\\bad\"quote\\Optima.exe").is_err());
    }
}
