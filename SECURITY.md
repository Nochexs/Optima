# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `1.0.x` (latest build) | Yes |
| Older builds | No (please update via the built-in updater or GitHub Releases) |

---

## Reporting a Vulnerability

If you discover a security issue in Optima, **please do not open a public issue with exploit details**.

Instead:
1. Use GitHub's **[Private Vulnerability Reporting](https://github.com/Nochexs/Optima/security/advisories/new)** on this repository.
2. Include a clear description, reproduction steps, and potential impact.
3. Expect an initial response as soon as reasonably possible.

---

## Security Architecture

Optima is designed to be lightweight, transparent, and conservative with system permissions:

- **Zero Hidden PowerShell Calls:** Hardware telemetry (CPU, RAM/SMBIOS, GPU/NVAPI, NVMe/SSD/HDD IOCTLs, EDID monitors, battery `SetupAPI`/`IOCTL_BATTERY_*`, PDH usage) uses native OS APIs directly in Rust instead of spawning hidden PowerShell scripts.
- **Hardened Auto-Updater (`src-tauri/src/updater.rs`):**
  - Enforces a strict HTTPS download URL whitelist (`https://github.com/Nochexs/Optima/releases/`).
  - Verifies minimum binary size and Windows PE (`MZ`) magic bytes before running.
  - Verifies SHA-256 hash before applying updates, with cache-busted requests and automatic retry on transient CDN mismatch.
  - Escapes batch paths safely (`%` escaping and `chcp 65001`) during replacement.
- **Atomic Local Storage (`src-tauri/src/storage.rs`):**
  - Writes `user.json` and hardware catalog files atomically using unique temporary filenames and `MoveFileExW` (`MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH`).
  - Restricts catalog writes to an explicit filename whitelist (`cpus.json`, `gpus.json`, `monitors.json`, `rams.json`) preventing path traversal.
- **External Link & WebView Safety:**
  - `open_external_url` allows only `http://` and `https://` URLs.
  - `open_app_data_dir` accepts no user-supplied path; it opens only Tauri's resolved `app_data_dir()`.
  - Browser find/print shortcuts (`F3`, `F7`, `Ctrl+F`, `Ctrl+G`, `Ctrl+P`) are disabled in WebView2.
- **Backend Database Hardening:**
  - Row Level Security (RLS) is enabled across all tables.
  - Direct anonymous `INSERT`/`UPDATE` permissions on telemetry are revoked; writes go through validated `SECURITY DEFINER` RPC functions.
- **Automated Verification:**
  - GitHub Actions CI (`windows-latest`) runs `tsc --noEmit`, `vite build`, `cargo check`, and `cargo test` on every push and pull request.
  - Dependabot monitors `npm`, `cargo`, and `github-actions` dependencies weekly.

---

## Known Limitations

- Prebuilt `Optima.exe` binaries are **not signed** with a paid commercial EV Code Signing certificate, so Windows Defender SmartScreen may display an "unrecognized app" prompt on first launch. Verify downloads using [`VERIFYING_RELEASES.md`](./VERIFYING_RELEASES.md).
- Optima has not yet undergone an independent third-party security audit.
