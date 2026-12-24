# Optima

**Optima** is a lightweight, modern, **open-source** system analysis tool for Windows built with **Tauri v2 (Rust + React + TypeScript + Tailwind CSS)**. It runs as a single portable executable (**`Optima.exe`**) with no installer required and updates itself automatically from inside the app.

---

## Download (Single File)

- **[Download Optima.exe (Latest Release)](https://github.com/Nochexs/Optima/releases/latest/download/Optima.exe)**
- **[All Releases & `SHA256SUMS.txt`](https://github.com/Nochexs/Optima/releases/latest)**

> Just download and double-click. When a new version or build is released, Optima checks automatically and updates itself.

### Requirements
- 64-bit Windows 10 (up to date) or Windows 11.
- **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11 and updated Windows 10).

---

## Features

- **Real-Time System Monitoring:** Live CPU, RAM (SMBIOS brand/DDR/speed), multi-GPU (dedicated & integrated), storage (`NVMe SSD` / `SSD` / `HDD`), monitor (EDID model/resolution/Hz/size), GPU temperature & fan speed (RPM), and Optima's own CPU/GPU/RAM usage.
- **Health & Warnings:** Instant disk occupancy warnings, GPU thermal/fan monitoring, and dual-GPU visibility.
- **Upgrade Suggestions & Comparison:** Bottleneck analysis and 4-way head-to-head comparison (**GPU | CPU | Monitor | RAM**) backed by indexed JSON catalogs (200 models each).
- **System Benchmark:** Standardized CPU single/multi-core, SIMD RAM bandwidth, multi-disk unbuffered (`FILE_FLAG_NO_BUFFERING`) read/write, and fullscreen 3-stage Three.js 3D GPU benchmark with V-Sync-independent measurement.
- **Built-in Auto-Updater & Feedback:** Periodic background update checks, startup auto-download, SHA-256 verification, bug reports & suggestions, and full **English / Turkish** localization.
- **Themes & Density:** Deep **Dark** and eye-friendly matte **Dim** themes, plus **Comfortable / Compact** card density.
- **Privacy First:** Zero hidden PowerShell calls (native Win32/SMBIOS/EDID/PDH/NVAPI). Anonymous telemetry is strictly opt-in and can be toggled or deleted anytime under **Settings → Privacy**.

---

## Windows SmartScreen Notice

![How to bypass Windows SmartScreen for Optima.exe](./assets/smartscreen-guide.gif)

### What you might see
On first launch, Windows Defender SmartScreen may display **"Windows protected your PC"**.

### Why this happens
Windows only automatically trusts executables signed with a paid **EV Code Signing Certificate** and high download reputation. Because Optima is a **100% open-source, independent, free** project, it does not carry a paid certificate. This warning does **not** mean the file is malicious.

### How to run safely
1. Verify the file hash against `SHA256SUMS.txt` on the [Releases](https://github.com/Nochexs/Optima/releases/latest) page.
2. In the SmartScreen dialog, click **More info**.
3. Click **Run anyway**.

---

## Verify Integrity (SHA-256)

Check the downloaded executable using PowerShell and compare it with `SHA256SUMS.txt` from the release page:

```powershell
Get-FileHash Optima.exe -Algorithm SHA256
```

---

## License

[MIT](./LICENSE)
