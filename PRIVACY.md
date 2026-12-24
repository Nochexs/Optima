# Privacy Policy

Optima is built with a **privacy-first, opt-in** approach.

## Local Data

Optima stores its local configuration and hardware catalog files in your OS application data directory (accessible from **Settings → Local JSON Files → Open Folder**):

- `user.json` — Your preferences (language, theme, refresh interval, temperature unit, consent choice, and a random anonymous UUID).
- `cpus.json`, `gpus.json`, `monitors.json`, `rams.json` — Local copies of the open-source hardware catalogs used for scoring and comparison.

Benchmark results and temporary disk test files are handled locally; the disk test file is written under `%TEMP%` and deleted immediately after the test completes.

---

## Anonymous Telemetry (Strictly Opt-In)

Optima **never sends system data without your explicit consent**. On first launch, you are asked whether you want to share an anonymous hardware summary to help improve hardware compatibility and upgrade suggestions.

### Shared (only if you opt in)
- Random anonymous device UUID *(not a hardware serial number)*
- Operating system version *(e.g. Windows 11)*
- CPU model name, GPU model name(s), and dedicated/integrated classification
- Monitor model, resolution, refresh rate (Hz), and physical size
- Total RAM capacity and basic SMBIOS summary (brand, DDR type, speed, stick count)
- Optima application version

### Never Shared
- Personal files, documents, or disk contents
- Windows username, email address, or computer name
- IP address, physical location, or MAC address
- Running applications, browser history, or usage logs

---

## Deleting Your Data

You can revoke consent at any time under **Settings → Privacy**. Turning off anonymous data sharing immediately sends a deletion request to remove your device's record from the server and updates your local `user.json`.
