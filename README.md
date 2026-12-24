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
[![OS](https://img.shields.io/badge/OS-Windows%2010%2F11%20x64-334155.svg)](#quick-start)

---

## Quick Start

Grab the portable single-file executable — no installer, no background services, no account required.

- **Binary:** [`Optima.exe` (Latest Release)](https://github.com/Nochexs/Optima/releases/latest/download/Optima.exe)
- **Checksums:** [`SHA256SUMS.txt`](https://github.com/Nochexs/Optima/releases/latest)
- **Requirements:** 64-bit Windows 10 or 11 with **Microsoft Edge WebView2 Runtime** (included by default on Windows 11 and updated Windows 10).

> Optima is an independent open-source project released without a paid EV code-signing certificate and has not undergone a formal third-party audit. Always check `SHA256SUMS.txt` before running a new download.

---

## Preview

| Dashboard (Dark) | System Health (Midnight) |
| --- | --- |
| ![Optima Dashboard - Dark Theme](assets/screenshots/dashboard-dark.png) | ![Optima Health - Midnight Theme](assets/screenshots/health-midnight.png) |

| Upgrade Suggestions (Forest) | Settings (Dim) |
| --- | --- |
| ![Optima Upgrades - Forest Theme](assets/screenshots/upgrades-forest.png) | ![Optima Settings - Dim Theme](assets/screenshots/settings-dim.png) |

---

## Capabilities

| Module | What Optima Does |
| --- | --- |
| **Live Telemetry** | Real-time CPU load, SMBIOS RAM specs, multi-GPU (dGPU/iGPU) detection, `NVMe SSD` / `SSD` / `HDD` classification, EDID monitor info, GPU temp & fan RPM, and Optima's own resource footprint. |
| **Health & Battery** | Disk capacity warnings, thermal/fan monitoring with laptop EC notes, and native laptop battery health (charge %, wear %, Wh capacity, cycle count — hidden on desktops). |
| **Benchmark Engine** | Standardized CPU single/multi-core, RAM bandwidth, multi-disk unbuffered I/O (`FILE_FLAG_NO_BUFFERING`), and fullscreen 3-stage Three.js 3D GPU test independent of display V-Sync. |
| **Upgrades & Compare** | Bottleneck detection, smart desktop/laptop upgrade picks with refresh controls, and 4-way comparison (**GPU · CPU · Monitor · RAM**) using 1,000-entry ETag-synced JSON catalogs. |
| **Personalization** | Four themes (**Dark**, **Dim**, **Midnight**, **Forest**), **Comfortable / Compact** density, English & Turkish UI, and one-click local JSON folder access from Settings. |

---

## Architecture & Security

Optima reads hardware sensors directly through native Rust / Win32 APIs rather than spawning hidden PowerShell scripts, avoiding unnecessary overhead and antivirus false positives.

- **Native Readers:** `SMBIOS`, `EDID`, `PDH`, `NVAPI`, `IOCTL_STORAGE_QUERY_PROPERTY`, `SetupAPI`, and `IOCTL_BATTERY_*`.
- **Safe Updates:** HTTPS allowlist (`github.com/Nochexs/Optima/releases/`), minimum size & PE (`MZ`) header check, cache-busted downloads, and SHA-256 verification before replacement.
- **Atomic Config Writes:** `user.json` and local catalog files are written via unique temp files and `MoveFileExW` with an explicit filename allowlist.
- **Opt-In Telemetry Only:** Nothing leaves your machine unless you explicitly consent on first launch. Toggle or delete server-side records anytime in **Settings → Privacy**.
- **CI & Dependencies:** Automated `windows-latest` checks (`tsc`, `vite build`, `cargo check`, `cargo test`) plus weekly Dependabot alerts.

Documentation: [`SECURITY.md`](./SECURITY.md) · [`PRIVACY.md`](./PRIVACY.md) · [`VERIFYING_RELEASES.md`](./VERIFYING_RELEASES.md) · [`CONTRIBUTING.md`](./CONTRIBUTING.md)

---

## First-Run Check (SHA-256 & SmartScreen)

![Windows SmartScreen walkthrough for Optima.exe](./assets/smartscreen-guide.gif)

```powershell
Get-FileHash .\Optima.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

Once the hash matches `SHA256SUMS.txt`, open `Optima.exe` and choose **More info → Run anyway** if SmartScreen prompts you.

---

## Build Locally

```bash
npm ci
npm run tauri dev
```

```bash
npx tsc --noEmit && npm run build
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

---

## License

Released under the [GNU AGPL v3.0 License](./LICENSE).
