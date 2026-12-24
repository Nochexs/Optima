# Optima

**Optima** is a lightweight, modern, **open-source** system analysis tool for Windows and macOS (MacBook) built with **Tauri v2 (Rust + React + TypeScript + Tailwind CSS)**.

---

## Download

### Windows (Single File — Portable)
- **[Download Optima.exe (Latest Release)](https://github.com/Nochexs/Optima/releases/latest/download/Optima.exe)**
- **[All Releases & `SHA256SUMS.txt`](https://github.com/Nochexs/Optima/releases/latest)**

> Just download and double-click. Optima checks for new releases automatically and updates itself inside the app.

### macOS / MacBook (DMG)
- **Apple Silicon (M1 / M2 / M3 / M4):** [`Optima-macos-apple-silicon.dmg`](https://github.com/Nochexs/Optima/releases/latest/download/Optima-macos-apple-silicon.dmg) *(built via GitHub Actions `macos-latest`)*
- **Intel Mac:** [`Optima-macos-intel.dmg`](https://github.com/Nochexs/Optima/releases/latest/download/Optima-macos-intel.dmg)

#### MacBook Installation Guide
1. Download the `.dmg` matching your Mac chip (Apple Silicon or Intel).
2. Double-click the `.dmg` and drag **Optima.app** into your **Applications** folder.
3. Because Optima is an open-source app without a paid Apple Developer ID certificate, macOS Gatekeeper may block the first launch. To open safely:
   - Try opening **Optima** once, then go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway**.
   - **Or** run this single command in Terminal:
     ```bash
     xattr -cr /Applications/Optima.app
     ```

### Requirements
- **Windows:** 64-bit Windows 10 (up to date) or Windows 11 with **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11 and updated Windows 10).
- **macOS:** macOS 12 Monterey or newer (Apple Silicon or Intel).

---

## Features

- **Real-Time System Monitoring:** Live CPU, RAM (SMBIOS / `system_profiler`), multi-GPU (dedicated & integrated), storage (`NVMe SSD` / `SSD` / `HDD`), monitor (EDID / display resolution, Hz, size), GPU temperature & fan speed (RPM), and Optima's own CPU/GPU/RAM usage.
- **Health & Warnings:** Instant disk occupancy warnings, GPU thermal/fan monitoring, dual-GPU visibility, and laptop EC fan notice.
- **Upgrade Suggestions & Comparison:** Bottleneck analysis, desktop/laptop smart upgrade recommendations with **Refresh** buttons, and 4-way head-to-head comparison (**GPU | CPU | Monitor | RAM**) backed by 1,000-model auto-updating JSON catalogs (ETag delta refresh).
- **System Benchmark:** Standardized CPU single/multi-core, SIMD RAM bandwidth, multi-disk unbuffered read/write, and fullscreen 3-stage Three.js 3D GPU benchmark with V-Sync-independent measurement.
- **Built-in Auto-Updater & Feedback:** Periodic background update checks, startup auto-download (Windows), SHA-256 verification, bug reports & suggestions, and full **English / Turkish** localization.
- **Themes & Density:** Deep **Dark** and eye-friendly matte **Dim** themes, plus **Comfortable / Compact** card density.
- **Privacy First:** Zero hidden PowerShell calls. Anonymous telemetry is strictly opt-in and can be toggled or deleted anytime under **Settings → Privacy**.

---

## macOS Gatekeeper Notice

![How to bypass macOS Gatekeeper for Optima.app](./assets/gatekeeper-guide.gif)

### What you might see
On first launch, macOS Gatekeeper may display **“Optima.app” Not Opened** (*“Apple could not verify Optima.app is free of malware”*) or **“damaged”**.

### Why this happens
macOS only automatically trusts apps signed and notarized with a paid **Apple Developer ID** certificate. Because Optima is a **100% open-source, independent, free** project, it does not carry a paid certificate. This warning does **not** mean the file is malicious.

### How to run safely
1. Verify the file hash against the `.sha256` file on the [Releases](https://github.com/Nochexs/Optima/releases/latest) page.
2. Try opening **Optima.app** once and click **Done** on the warning dialog.
3. Open **System Settings → Privacy & Security**, scroll down to **Security**, and click **Open Anyway**.
4. **Or** run this single command in Terminal:
   ```bash
   xattr -cr /Applications/Optima.app
   ```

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

Check the downloaded file and compare it with `SHA256SUMS.txt` (or `.sha256` on macOS) from the release page:

```powershell
# Windows (PowerShell)
Get-FileHash Optima.exe -Algorithm SHA256
```

```bash
# macOS (Terminal)
shasum -a 256 Optima-macos-apple-silicon.dmg
```

---

## License

[MIT](./LICENSE)
