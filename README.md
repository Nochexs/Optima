<p align="left">
  <img src="src-tauri/icons/128x128.png" width="56" alt="Optima" align="left" />
  <strong>&nbsp;&nbsp;Optima</strong><br />
  &nbsp;&nbsp;Fast, portable Windows hardware inspection &amp; benchmarking built on Tauri v2 and Rust.
</p>

<br clear="left" />

[![License](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](./LICENSE)
[![CI](https://github.com/Nochexs/Optima/actions/workflows/ci.yml/badge.svg)](https://github.com/Nochexs/Optima/actions/workflows/ci.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/Nochexs/Optima/badge)](https://scorecard.dev/viewer/?uri=github.com/Nochexs/Optima)
[![Release](https://img.shields.io/github/v/release/Nochexs/Optima?color=10b981)](https://github.com/Nochexs/Optima/releases/latest)
[![OS](https://img.shields.io/badge/OS-Windows%2010%2F11%20x64-334155.svg)](#english)

**[English](#english)** · **[Türkçe](#türkçe)**

---

## Preview

| Dashboard (Dark) | Display & Monitor Control (Midnight) |
| --- | --- |
| ![Optima Dashboard - Dark Theme](assets/screenshots/dashboard-dark.png) | ![Optima Display Control - Midnight Theme](assets/screenshots/display-midnight.png) |

| Upgrade Suggestions (Forest) | Settings (Dim) |
| --- | --- |
| ![Optima Upgrades - Forest Theme](assets/screenshots/upgrades-forest.png) | ![Optima Settings - Dim Theme](assets/screenshots/settings-dim.png) |

---

## English

### Quick Start
Grab the portable single-file executable — no installer, no background services, no account required.

- **Binary:** [`Optima.exe` (Latest Release)](https://github.com/Nochexs/Optima/releases/latest/download/Optima.exe)
- **Checksums:** [`SHA256SUMS.txt`](https://github.com/Nochexs/Optima/releases/latest)
- **Requirements:** 64-bit Windows 10 or 11 with **Microsoft Edge WebView2 Runtime** (included by default on Windows 11 and updated Windows 10).

> Optima is an independent open-source project released without a paid EV code-signing certificate and has not undergone a formal third-party audit. Always check `SHA256SUMS.txt` before running a new download.

### Capabilities

| Module | What Optima Does |
| --- | --- |
| **Live Telemetry** | Real-time CPU load, SMBIOS RAM specs, multi-GPU (dGPU/iGPU) detection, `NVMe SSD` / `SSD` / `HDD` classification, EDID monitor info, GPU temp & fan RPM, and Optima's own resource footprint. |
| **Health & Battery** | Disk capacity warnings, thermal/fan monitoring with laptop EC notes, and native laptop battery health (charge %, wear %, Wh capacity, cycle count — hidden on desktops). |
| **Benchmark Engine** | Standardized CPU single/multi-core, RAM bandwidth, multi-disk unbuffered I/O (`FILE_FLAG_NO_BUFFERING`), and fullscreen 3-stage Three.js 3D GPU test independent of display V-Sync. |
| **Upgrades & Compare** | Bottleneck detection, smart desktop/laptop upgrade picks with refresh controls, and 4-way comparison (**GPU · CPU · Monitor · RAM**) using 1,000-entry ETag-synced JSON catalogs. |
| **Personalization** | Four themes (**Dark**, **Dim**, **Midnight**, **Forest**), **Comfortable / Compact** density, English & Turkish UI, and a desktop shortcut button in Settings. |

### Architecture & Security
Optima reads hardware sensors directly through native Rust / Win32 APIs (`SMBIOS`, `EDID`, `PDH`, `NVAPI`, `IOCTL_STORAGE_QUERY_PROPERTY`, `SetupAPI`, `IOCTL_BATTERY_*`) rather than spawning hidden PowerShell scripts.

- **Safe Updates:** HTTPS allowlist (`github.com/Nochexs/Optima/releases/`), minimum size & PE (`MZ`) header check, cache-busted downloads, and SHA-256 verification before replacement.
- **Atomic Config Writes:** `user.json` is stored in `%APPDATA%\com.optima.app\` and written via unique temp files and `MoveFileExW`.
- **Opt-In Telemetry Only:** Nothing leaves your machine unless you explicitly consent on first launch. Toggle or delete server-side records anytime in **Settings → Privacy**.
- **CI & Supply Chain:** `windows-latest` CI, CodeQL SAST, weekly Dependabot updates, SHA-pinned Actions, and [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/Nochexs/Optima).

Docs: [`SECURITY.md`](./SECURITY.md) · [`PRIVACY.md`](./PRIVACY.md) · [`VERIFYING_RELEASES.md`](./VERIFYING_RELEASES.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md)

### First-Run Check (SHA-256 & SmartScreen)

![Windows SmartScreen walkthrough for Optima.exe](./assets/smartscreen-guide.gif)

```powershell
Get-FileHash .\Optima.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

Once the hash matches `SHA256SUMS.txt`, open `Optima.exe` and choose **More info → Run anyway** if SmartScreen prompts you.

### Build Locally

```bash
npm ci
npm run tauri dev

npx tsc --noEmit && npm run build
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

---

## Türkçe

### Hızlı Başlangıç
Tek dosya taşınabilir çalıştırılabilir sürümü indirin — kurulum, arka plan servisi veya hesap gerektirmez.

- **İndirme:** [`Optima.exe` (Son Sürüm)](https://github.com/Nochexs/Optima/releases/latest/download/Optima.exe)
- **Doğrulama:** [`SHA256SUMS.txt`](https://github.com/Nochexs/Optima/releases/latest)
- **Gereksinimler:** 64-bit Windows 10 veya 11 ve **Microsoft Edge WebView2 Runtime** (Windows 11 ve güncel Windows 10'da yerleşik gelir).

> Optima bağımsız ve açık kaynaklı bir projedir; ücretli EV kod imzalama sertifikası bulunmadığı için Windows SmartScreen uyarısı gösterebilir. Yeni bir indirmeyi çalıştırmadan önce mutlaka `SHA256SUMS.txt` ile doğrulayın.

### Özellikler

| Modül | Açıklama |
| --- | --- |
| **Canlı İzleme** | Anlık CPU yükü, SMBIOS RAM bilgileri, çift GPU (harici/dahili) algılama, `NVMe SSD` / `SSD` / `HDD` ayrımı, EDID monitör bilgisi, GPU sıcaklık & fan RPM ve Optima'nın kendi kaynak tüketimi. |
| **Sağlık & Pil** | Disk doluluk uyarıları, GPU sıcaklık/fan takibi (dizüstü EC notuyla) ve native dizüstü pil sağlığı (şarj %, sağlık %, Wh kapasite, döngü sayısı — masaüstünde gizlenir). |
| **Benchmark Motoru** | Standart tekli/çoklu çekirdek CPU, RAM bant genişliği, tüm disklerde önbelleksiz I/O (`FILE_FLAG_NO_BUFFERING`) ve V-Sync'ten bağımsız tam ekran 3 aşamalı Three.js 3D GPU testi. |
| **Yükseltme & Kıyaslama** | Darboğaz analizi, masaüstü/dizüstü uyumlu yükseltme önerileri ve 1.000 modelli ETag güncellemeli 4'lü karşılaştırma (**GPU · CPU · Monitör · RAM**). |
| **Kişiselleştirme** | Dört tema (**Koyu**, **Loş**, **Gece**, **Zümrüt**), **Konforlu / Sıkı** kart yoğunluğu, Türkçe & İngilizce arayüz ve Ayarlar'da masaüstü kısayol oluşturma butonu. |

### Mimari & Güvenlik
Optima, gizli PowerShell betikleri çalıştırmak yerine donanım sensörlerini doğrudan native Rust / Win32 API'leri (`SMBIOS`, `EDID`, `PDH`, `NVAPI`, `IOCTL_STORAGE_QUERY_PROPERTY`, `SetupAPI`, `IOCTL_BATTERY_*`) üzerinden okur.

- **Güvenli Güncelleme:** HTTPS URL beyaz listesi, minimum boyut & PE (`MZ`) başlık kontrolü, önbellek atlamalı indirme ve değiştirme öncesi SHA-256 doğrulaması.
- **Atomik Kayıt:** `user.json` dosyası `%APPDATA%\com.optima.app\` altında benzersiz geçici dosya ve `MoveFileExW` ile güvenle yazılır.
- **İsteğe Bağlı Telemetri:** İlk açılışta izin vermediğiniz sürece hiçbir veri gönderilmez. İstediğiniz zaman **Ayarlar → Gizlilik** üzerinden kapatıp sunucudaki kaydınızı silebilirsiniz.
- **CI & Tedarik Zinciri:** `windows-latest` CI, CodeQL SAST, haftalık Dependabot güncellemeleri, SHA sabitli Action'lar ve [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/Nochexs/Optima).

### İlk Çalıştırma Doğrulaması (SHA-256 & SmartScreen)

```powershell
Get-FileHash .\Optima.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

Özet değeri `SHA256SUMS.txt` ile eşleştikten sonra `Optima.exe`'yi açıp SmartScreen çıkarsa **Ek bilgi → Yine de çalıştır** seçeneğini kullanın.

---

## License / Lisans

Released under the [GNU AGPL v3.0 License](./LICENSE).
