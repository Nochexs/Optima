// Optima-Setup (Optima-Setup.exe) Tauri v2 giriş noktası
mod installer;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            installer::download_and_install_optima,
            installer::launch_installed_optima,
            installer::exit_setup,
        ])
        .run(tauri::generate_context!())
        .expect("Optima-Setup başlatılırken hata oluştu");
}
