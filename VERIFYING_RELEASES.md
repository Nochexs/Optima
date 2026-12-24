# Verifying Releases

Because Optima is an independent, open-source project without a paid commercial EV Code Signing certificate, Windows Defender SmartScreen may display **"Windows protected your PC"** on first launch.

Always verify the integrity of downloaded binaries using the published **SHA-256** checksum before running them.

---

## 1. Check SHA-256 on Windows (PowerShell)

Download `Optima.exe` and `SHA256SUMS.txt` from the [Latest Release](https://github.com/Nochexs/Optima/releases/latest) page, then run:

```powershell
Get-FileHash .\Optima.exe -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

Confirm that the computed hash matches the hash in `SHA256SUMS.txt` and on the release page (case-insensitive).

If the hashes do **not** match, delete the file immediately and re-download it from the official GitHub Releases page.

---

## 2. Running After Verification (Windows SmartScreen)

![How to bypass Windows SmartScreen for Optima.exe](./assets/smartscreen-guide.gif)

1. Double-click `Optima.exe`.
2. In the SmartScreen dialog, click **More info**.
3. Click **Run anyway**.

---

## 3. Built-in Auto-Updater Verification

When Optima updates itself inside the app, it automatically:
- Restricts downloads to `https://github.com/Nochexs/Optima/releases/`.
- Verifies minimum file size and Windows PE (`MZ`) header bytes.
- Validates the downloaded file's SHA-256 hash against the published release digest before replacing the executable.
