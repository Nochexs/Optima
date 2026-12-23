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
