<div align="center">

<img src="src-tauri/icons/128x128.png" width="80" alt="Optima Logo" />

# Optima
**Lightweight. Transparent. Yours.**

A fast, open-source Windows system analysis, health monitoring, and benchmarking tool built with **Tauri v2 (Rust + React + TypeScript + Tailwind CSS)**.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![CI](https://github.com/Nochexs/Optima/actions/workflows/ci.yml/badge.svg)](https://github.com/Nochexs/Optima/actions/workflows/ci.yml)
[![Latest Release](https://img.shields.io/github/v/release/Nochexs/Optima?label=Release&color=0ea5e9)](https://github.com/Nochexs/Optima/releases/latest)
[![Platform: Windows](https://img.shields.io/badge/Platform-Windows%2010%20%7C%2011-lightgray.svg)](#requirements)
[![Tauri v2](https://img.shields.io/badge/Built%20with-Tauri%20v2-24C8DB.svg)](https://v2.tauri.app/)

</div>

<br />

> [!NOTE]
> **Optima** is built by a solo developer with the help of **AI coding tools**. It has not had an external third-party security audit yet, and prebuilt `Optima.exe` binaries are currently unsigned (Windows Defender SmartScreen may show an unrecognized developer prompt unless built from source). Always verify downloads with `SHA256SUMS.txt`.

---

## Download

- **[Download Optima.exe (Latest Portable Release)](https://github.com/Nochexs/Optima/releases/latest/download/Optima.exe)**
- **[All Releases & `SHA256SUMS.txt`](https://github.com/Nochexs/Optima/releases/latest)**

> Just download and double-click. Optima checks for updates automatically and verifies SHA-256 checksums before applying them.

### Requirements
- **Windows:** 64-bit Windows 10 (up to date) or Windows 11 with **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11 and updated Windows 10).

---

## How It Works

- **Real-Time System Monitoring:** Live CPU, RAM (SMBIOS), multi-GPU (dedicated & integrated), storage (`NVMe SSD` / `SSD` / `HDD`), monitor (EDID resolution, Hz, size), GPU temperature & fan speed (RPM), and Optima's own CPU/GPU/RAM usage.
- **Health & Laptop Battery:** Instant disk occupancy warnings, GPU thermal/fan monitoring, dual-GPU visibility, laptop EC fan notice, and native laptop battery status & health (charge %, wear %, Wh capacity, cycle count — automatically hidden on desktops).
- **Upgrade Suggestions & Comparison:** Bottleneck analysis, desktop/laptop smart upgrade recommendations with **Refresh** buttons, and 4-way head-to-head comparison (**GPU | CPU | Monitor | RAM**) backed by 1,000-model auto-updating JSON catalogs (ETag delta refresh).
- **System Benchmark:** Standardized CPU single/multi-core, SIMD RAM bandwidth, multi-disk unbuffered read/write, and fullscreen 3-stage Three.js 3D GPU benchmark with V-Sync-independent measurement.
- **Themes & Localization:** Four eye-friendly themes (**Dark**, **Dim**, **Midnight**, **Forest**), **Comfortable / Compact** card density, and full **English / Turkish** UI.
- **Local JSON Access:** View, copy the path of, or directly open the folder containing `user.json` and the 4 hardware catalog JSON files from **Settings**.
- **Privacy First:** Strictly opt-in anonymous telemetry that can be toggled or deleted anytime under **Settings → Privacy**.

---

## Windows SmartScreen Notice

![How to bypass Windows SmartScreen for Optima.exe](./assets/smartscreen-guide.gif)

1. Verify the downloaded file against `SHA256SUMS.txt` on the [Releases](https://github.com/Nochexs/Optima/releases/latest) page.
2. Double-click `Optima.exe`.
3. In the SmartScreen dialog, click **More info** → **Run anyway**.

See [`VERIFYING_RELEASES.md`](./VERIFYING_RELEASES.md) for the full PowerShell verification steps.

---

## Security & Technical Details

- **Zero Hidden PowerShell Calls:** Native Rust Win32 APIs (`SMBIOS`, `EDID`, `PDH`, `NVAPI`, `IOCTL_STORAGE_QUERY_PROPERTY`, `SetupAPI` / `IOCTL_BATTERY_*`) collect hardware data directly to prevent antivirus false positives.
- **Hardened Auto-Updater:** Strict HTTPS release URL whitelist (`https://github.com/Nochexs/Optima/releases/`), minimum size & Windows PE (`MZ`) header validation, cache-busted downloads, and SHA-256 verification before replacement.
- **Atomic Local Storage:** `user.json` and catalog JSON writes use unique temporary files with `MoveFileExW` (`MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH`) and an explicit catalog filename whitelist.
- **Database Security:** Row Level Security (RLS) enabled with direct anonymous telemetry writes revoked in favor of validated `SECURITY DEFINER` RPCs.
- **Continuous Verification:** Automated CI on `windows-latest` (`tsc`, `vite build`, `cargo check`, `cargo test`) plus weekly Dependabot updates.

Docs: [`SECURITY.md`](./SECURITY.md) · [`PRIVACY.md`](./PRIVACY.md) · [`VERIFYING_RELEASES.md`](./VERIFYING_RELEASES.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md)

### Build from Source

```bash
npm ci
npm run tauri dev

# Verify frontend & Rust checks
npx tsc --noEmit
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

---

## Verify Integrity (SHA-256)

```powershell
# Windows (PowerShell)
Get-FileHash .\Optima.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

---

## Support & Feedback

Optima is free, open-source software under the **[MIT License](./LICENSE)**. If you encounter a bug or have a suggestion, open an issue or use the built-in **Feedback** tab inside the app.
