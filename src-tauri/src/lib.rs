// Optima Tauri v2 ana kütüphane girişi
mod hardware;
mod storage;
mod updater;

/// Uygulama başlatıcı, kalıcı durum ve IPC komut kayıtları
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(hardware::HardwareState::new())
        .invoke_handler(tauri::generate_handler![
            hardware::get_system_snapshot,
            hardware::set_hardware_polling_interval,
            storage::read_user_file,
            storage::write_user_file,
            updater::get_app_version,
            updater::get_update_file_size,
            updater::download_and_run_update,
        ])
        .run(tauri::generate_context!())
        .expect("Optima uygulaması başlatılırken hata oluştu");
}
