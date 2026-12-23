// Yerel kullanıcı yapılandırma dosyası (%APPDATA%\com.optima.app\user.json) yönetimi
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

/// user.json dosyasının tam yolunu döndürür ve üst klasörü oluşturur
fn resolve_user_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("appDataDir yolu alınamadı: {e}"))?;

    if !dir.exists() {
        fs::create_dir_all(&dir)
            .map_err(|e| format!("Uygulama veri klasörü oluşturulamadı: {e}"))?;
    }

    Ok(dir.join("user.json"))
}

/// user.json içeriğini okur; dosya henüz yoksa None döndürür
#[tauri::command]
pub fn read_user_file(app: AppHandle) -> Result<Option<String>, String> {
    let path = resolve_user_file_path(&app)?;
    if !path.exists() {
        return Ok(None);
    }

    let content = fs::read_to_string(&path)
        .map_err(|e| format!("user.json okunamadı: {e}"))?;
    Ok(Some(content))
}

/// user.json içeriğini güvenli biçimde (geçici dosya üzerinden) yazar
#[tauri::command]
pub fn write_user_file(app: AppHandle, content: String) -> Result<(), String> {
    let path = resolve_user_file_path(&app)?;
    let tmp_path = path.with_extension("json.tmp");

    fs::write(&tmp_path, content.as_bytes())
        .map_err(|e| format!("Geçici user.json yazılamadı: {e}"))?;

    // Windows'ta hedef dosya varsa rename öncesi atomik değişim için üzerine yaz
    if path.exists() {
        fs::remove_file(&path)
            .map_err(|e| format!("Eski user.json değiştirilemedi: {e}"))?;
    }

    fs::rename(&tmp_path, &path)
        .map_err(|e| format!("user.json kaydedilemedi: {e}"))?;

    Ok(())
}

/// Masaüstünde Optima.lnk kısayolunun zaten mevcut olup olmadığını kontrol eder
#[tauri::command]
pub fn has_desktop_shortcut(app: AppHandle) -> bool {
    app.path()
        .desktop_dir()
        .map(|d| d.join("Optima.lnk").exists())
        .unwrap_or(false)
}

/// PowerShell kullanmadan saf Rust (mslnk) ile masaüstüne Optima.lnk kısayolu oluşturur
#[tauri::command]
pub fn create_desktop_shortcut(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let desktop = app
            .path()
            .desktop_dir()
            .map_err(|e| format!("Masaüstü yolu alınamadı: {e}"))?;
        let shortcut_path = desktop.join("Optima.lnk");
        let exe_path = std::env::current_exe()
            .map_err(|e| format!("Uygulama yolu alınamadı: {e}"))?;

        let mut link = mslnk::ShellLink::new(&exe_path)
            .map_err(|e| format!("Kısayol hazırlanamadı: {e}"))?;
        if let Some(parent) = exe_path.parent() {
            link.set_working_dir(Some(parent.to_string_lossy().to_string()));
        }
        link.set_name(Some("Optima Sistem Analiz Aracı".to_string()));

        link.create_lnk(&shortcut_path)
            .map_err(|e| format!("Masaüstü kısayolu oluşturulamadı: {e}"))?;
    }

    Ok(())
}
