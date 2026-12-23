// Optima-Setup indirme, NSIS sessiz kurulum ve başlatma komutları
use futures_util::StreamExt;
use reqwest::header::USER_AGENT;
use serde::Serialize;
use std::fs::File;
use std::io::{BufWriter, Write};
use std::path::PathBuf;
use std::process::Command;
use tauri::{AppHandle, Emitter};

/// İndirme ilerlemesini arayüze bildiren event yükü
#[derive(Debug, Clone, Serialize)]
pub struct SetupProgress {
    pub downloaded: u64,
    pub total: u64,
}

/// Optima-Update.exe dosyasını %TEMP%\Optima-Update.exe yoluna stream ederek indirir
/// ve NSIS sessiz kurulum komutunu çalıştırır: Optima-Update.exe /S /D=<SEÇİLEN_YOL>
#[tauri::command]
pub async fn download_and_install_optima(
    app: AppHandle,
    url: String,
    install_dir: String,
) -> Result<(), String> {
    // Yolun başındaki/sonundaki boşlukları ve olası tırnakları temizle
    let clean_dir = install_dir
        .trim()
        .trim_matches('"')
        .trim_end_matches(['\\', '/'])
        .to_string();

    if clean_dir.is_empty() {
        return Err("Geçerli bir kurulum klasörü seçilmedi.".to_string());
    }

    let client = reqwest::Client::builder()
        .user_agent("Optima-Setup/1.0")
        .build()
        .map_err(|e| format!("HTTP istemcisi oluşturulamadı: {e}"))?;

    let response = client
        .get(&url)
        .header(USER_AGENT, "Optima-Setup/1.0")
        .send()
        .await
        .map_err(|e| format!("Kurulum paketi indirilemedi: {e}"))?;

    if !response.status().is_success() {
        if response.status() == reqwest::StatusCode::NOT_FOUND {
            return Err(
                "Kurulum paketi henüz GitHub Releases üzerinde yayınlanmadı (HTTP 404). Supabase app_updates.download_url alanını geçerli Optima-Update.exe linkiyle güncelleyin.".to_string(),
            );
        }
        return Err(format!("İndirme başarısız (HTTP {})", response.status()));
    }

    let total = response.content_length().unwrap_or(0);
    let temp_installer = std::env::temp_dir().join("Optima-Update.exe");

    // Dosya tanıtıcısının NSIS çalıştırılmadan önce kapanması için ayrı blokta yaz
    {
        let file = File::create(&temp_installer)
            .map_err(|e| format!("Geçici kurulum dosyası oluşturulamadı: {e}"))?;
        let mut writer = BufWriter::new(file);

        let mut downloaded: u64 = 0;
        let mut stream = response.bytes_stream();

        while let Some(chunk_result) = stream.next().await {
            let chunk = chunk_result.map_err(|e| format!("İndirme akışı kesildi: {e}"))?;
            writer
                .write_all(&chunk)
                .map_err(|e| format!("Dosya yazma hatası: {e}"))?;

            downloaded += chunk.len() as u64;

            let _ = app.emit("setup-progress", SetupProgress { downloaded, total });
        }

        writer
            .flush()
            .map_err(|e| format!("Dosya tamponu boşaltılamadı: {e}"))?;
    }

    // Kurulum aşamasına geçildiğini arayüze bildir
    let _ = app.emit("setup-installing", ());

    // NSIS kuralı: /D= her zaman en sonda olmalı ve boşluk içeren yollarda bile tırnak konulmamalı.
    // perMachine NSIS paketi yönetici izni istediği için (os error 740) Windows'ta UAC ile (Start-Process -Verb RunAs) başlatıyoruz.
    #[cfg(target_os = "windows")]
    let status = {
        let escaped_exe = temp_installer.to_string_lossy().replace('\'', "''");
        let escaped_dir = clean_dir.replace('\'', "''");
        let ps_script = format!(
            "$p = Start-Process -FilePath '{escaped_exe}' -ArgumentList '/S /D={escaped_dir}' -Verb RunAs -Wait -PassThru; exit $p.ExitCode"
        );

        use std::os::windows::process::CommandExt;
        Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
            .creation_flags(0x0800_0000)
            .status()
            .map_err(|e| format!("Sessiz kurulum başlatılamadı: {e}"))?
    };

    #[cfg(not(target_os = "windows"))]
    let status = Command::new(&temp_installer)
        .arg("/S")
        .arg(format!("/D={clean_dir}"))
        .status()
        .map_err(|e| format!("Sessiz kurulum başlatılamadı: {e}"))?;

    if !status.success() {
        return Err(format!(
            "NSIS kurulumu hata koduyla sonlandı: {:?}",
            status.code()
        ));
    }

    Ok(())
}

/// Kurulum tamamlandıktan sonra seçilen klasördeki Optima.exe uygulamasını başlatır ve sihirbazı kapatır
#[tauri::command]
pub fn launch_installed_optima(app: AppHandle, install_dir: String) -> Result<(), String> {
    let exe_path = PathBuf::from(install_dir.trim().trim_matches('"')).join("Optima.exe");
    if !exe_path.exists() {
        return Err(format!("Optima.exe bulunamadı: {}", exe_path.display()));
    }

    Command::new(&exe_path)
        .spawn()
        .map_err(|e| format!("Optima başlatılamadı: {e}"))?;

    app.exit(0);
    Ok(())
}

/// Kurulum sihirbazını kapatır
#[tauri::command]
pub fn exit_setup(app: AppHandle) {
    app.exit(0);
}
