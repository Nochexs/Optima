// Optima Tauri v2 ana kütüphane girişi
mod benchmark;
mod hardware;
mod monitor_control;
mod storage;
mod updater;

/// Dış http/https bağlantılarını varsayılan tarayıcıda güvenli biçimde açar (Tauri WebView hedef engeli için)
#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://") && !trimmed.starts_with("http://") {
        return Err("Yalnızca http veya https bağlantıları açılabilir.".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

        let verb: Vec<u16> = OsStr::new("open").encode_wide().chain(Some(0)).collect();
        let target: Vec<u16> = OsStr::new(trimmed).encode_wide().chain(Some(0)).collect();

        let res = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                verb.as_ptr(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            )
        };

        if (res as isize) <= 32 {
            return Err("Bağlantı varsayılan tarayıcıda açılamadı.".to_string());
        }
    }

    #[cfg(target_os = "macos")]
    {
        let status = std::process::Command::new("open")
            .arg(trimmed)
            .status()
            .map_err(|e| format!("Bağlantı varsayılan tarayıcıda açılamadı: {e}"))?;
        if !status.success() {
            return Err("Bağlantı varsayılan tarayıcıda açılamadı.".to_string());
        }
    }

    Ok(())
}

/// Uygulama başlatıcı, kalıcı durum ve IPC komut kayıtları
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(hardware::HardwareState::new())
        .manage(benchmark::BenchmarkState::new())
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            benchmark::run_system_benchmark,
            benchmark::cancel_system_benchmark,
            hardware::get_system_snapshot,
            hardware::set_hardware_polling_interval,
            monitor_control::get_monitor_controls,
            monitor_control::set_monitor_vcp_value,
            monitor_control::set_monitor_software_gamma,
            storage::read_user_file,
            storage::write_user_file,
            storage::has_desktop_shortcut,
            storage::create_desktop_shortcut,
            updater::get_app_version,
            updater::get_update_file_size,
            updater::download_and_run_update,
        ])
        .run(tauri::generate_context!())
        .expect("Optima uygulaması başlatılırken hata oluştu");
}
