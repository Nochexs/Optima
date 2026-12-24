# Contributing to Optima

Thank you for your interest in contributing to **Optima**! Bug reports, performance fixes, hardware catalog additions, and pull requests are all welcome.

---

## Prerequisites

- **Node.js** 20 or newer
- **Rust** stable toolchain (`rustup`)
- **Windows 10/11** with **Microsoft Edge WebView2 Runtime** and C++ Build Tools (for Tauri builds)

---

## Local Development

```bash
# Install frontend dependencies
npm ci

# Run the desktop app in development mode
npm run tauri dev
```

---

## Verification Before Opening a PR

Please make sure all checks pass locally (these mirror `.github/workflows/ci.yml`):

```bash
# TypeScript typecheck & frontend build
npx tsc --noEmit
npm run build

# Rust check & unit tests
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml
```

---

## Guidelines

- **No hidden PowerShell calls** in Rust — use native Win32/SMBIOS/EDID/PDH/IOCTL APIs to avoid antivirus false positives.
- **Keep TR & EN localization in sync** when adding or changing UI strings (`src/i18n/tr.ts` and `src/i18n/en.ts`).
- **Keep security docs accurate** if you change updater logic, storage paths, or telemetry fields.
- For security vulnerabilities, see [`SECURITY.md`](./SECURITY.md) instead of opening a public issue.
