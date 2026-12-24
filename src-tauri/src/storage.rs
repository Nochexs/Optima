// Yerel kullanıcı yapılandırma dosyası (%APPDATA%\com.optima.app\user.json) yönetimi
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::{AppHandle, Manager};

static WRITE_COUNTER: AtomicU64 = AtomicU64::new(0);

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

/// Dosyayı atomik olarak (benzersiz geçici dosya ve MoveFileExW/rename ile) yazar
fn write_file_atomic(path: &Path, content: &str, prefix: &str) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Uygulama veri klasörü belirlenemedi.".to_string())?;
    let seq = WRITE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp_path = parent.join(format!("{prefix}.{}.{}.tmp", std::process::id(), seq));

    fs::write(&tmp_path, content.as_bytes())
        .map_err(|e| format!("Geçici {prefix} yazılamadı: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::ffi::OsStrExt;
        const MOVEFILE_REPLACE_EXISTING: u32 = 0x1;
        const MOVEFILE_WRITE_THROUGH: u32 = 0x8;

        extern "system" {
            fn MoveFileExW(
                lp_existing_file_name: *const u16,
                lp_new_file_name: *const u16,
                dw_flags: u32,
            ) -> i32;
        }

        let src: Vec<u16> = tmp_path.as_os_str().encode_wide().chain(Some(0)).collect();
        let dst: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();

        let ok = unsafe {
            MoveFileExW(
                src.as_ptr(),
                dst.as_ptr(),
                MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
            )
        };
        if ok == 0 {
            let err = std::io::Error::last_os_error();
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("{prefix} atomik olarak kaydedilemedi: {err}"));
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        if let Err(e) = fs::rename(&tmp_path, path) {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("{prefix} kaydedilemedi: {e}"));
        }
    }

    Ok(())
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

/// user.json içeriğini atomik olarak (benzersiz geçici dosya ve MoveFileExW ile) yazar
#[tauri::command]
pub fn write_user_file(app: AppHandle, content: String) -> Result<(), String> {
    let path = resolve_user_file_path(&app)?;
    write_file_atomic(&path, &content, "user.json")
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
