# Coyote Setup (0.15.0): the Tauri setup app

Since 0.15.0 there is a second installer that **looks like Studio**: `installer-app/` (Tauri 2 + Rust + React, the same `theme.ts` as Studio, so the same themes, accent color and fonts).
It is one file, `Coyote-Setup-<version>.exe`: the setup program with a zip payload appended to it (`tools/make_setup_payload.py`). The setup reads that zip from the end of its own .exe
(or `payload.zip` next to it, for testing). It installs per user (no administrator): files into `%LOCALAPPDATA%\Coyote`, `uninstall.exe` (the same program without the payload), Add/Remove Programs entry,
`.coy`/`.cyproj`/`.cysln`/`.cytpl` association, PATH, Start menu and desktop shortcuts. Pages: Welcome, Components, Location, Look, Install, Finish. The **Look** page picks theme, accent and fonts (dropdown or a custom CSS font);
they restyle the setup at once and are written into Studio's `settings.json` so Studio starts the same way. Uninstall: Add/Remove Programs runs `uninstall.exe --uninstall`.

| Part | What |
|---|---|
| `installer-app/src-tauri/src/payload.rs` | zip reader for the payload (stored/deflate, CRC checked, no zip64, path-escape checks), works behind an .exe |
| `manifest.rs`, `install.rs`, `pathedit.rs` | components.json, selection with dependencies, extraction with progress, uninstaller stub, Studio settings merge, PATH edits |
| `win.rs` (Windows only) | registry, shortcuts (PowerShell, values passed in environment variables), PATH (writes REG_EXPAND_SZ through .NET) |
| `installer-app/src` | the React pages; `mock.ts` answers in a plain browser |
| `tools/make_setup_payload.py` | `make_setup_layout.py` output -> payload zip -> `stub + payload` |

Components whose `components.json` entry has a `url` (a download) are shown as "Not included in this setup": this setup has no HTTPS client (no new crates were added). Ship everything in the payload, or use the Win32 bootstrapper below, which downloads.
CI (`ci.yml`, job windows-installer) builds only this setup (artifact `coyote-setup`; the old Inno installer is no longer built); `tests.yml` job `setup-app` runs `npm run build`, `cargo test --locked` and a debug build on Linux and Windows.
**Verified:** the Rust core (9 tests, including the real Python payload builder), type check, and the UI by screenshots with the mock. **Not verified:** a Windows build, `win.rs` (never compiled), WebView2 on a clean machine, a real install, uninstall and file associations.
Needs WebView2 (present on Windows 10/11 with Edge). The old Inno installer and the old Electron Studio are no longer built by CI or shipped (their folders `installer/coyote.iss` and `studio/` remain in the repo). The first step of the setup is the **theme**; then the components (toolchain, Studio, Vision UI, VS Code extension and every design/designer pack).

---

## The Win32 bootstrapper (0.12.0)

`Coyote-Setup.exe` (source: `installer/bootstrapper/`) is a small C++ Win32 program in the style of the Visual Studio Installer:
choose **components**, an install folder and a few options, then it installs. Per-user by default (`%LOCALAPPDATA%\Programs\Coyote`, no administrator).

| File | Role |
|---|---|
| `setup_core.hpp/.cpp` | portable: manifest reader, selection with dependencies, SHA-256, PATH edits, command line. Tested on Linux. |
| `main_win.cpp` | the window, download, extraction, registry (PATH, `.coy`/`.cyproj`/`.cysln`/`.cytpl` association, Add/Remove Programs), Start Menu shortcut, uninstall |
| `tests/run.sh` | tests of the portable core |
| `tools/make_setup_layout.py` | builds the folder to ship: `Coyote-Setup.exe`, `components.json`, one zip per component |

## Components (components.json)
`core` (required: tools, libs, docs, samples), `native` (LLVM/clang), `studio`, `vision` (Vision UI, off by default), `vscode`.
Each has `payload` (zip next to the setup), optional `url` (**downloaded** when the zip is not next to the setup), `sha256` (checked),
`needs`, `required`, `default`, `sizeBytes`. Making Vision UI downloadable: `make_setup_layout.py ... --url-vision https://.../vision.zip`
(the zip is written as `_to-upload-vision.zip`, not shipped with the setup).

## Build
```
tools/stage.sh <bin> <studio> <stage> [vsix]
cmake -B build -DCOYOTE_BUILD_SETUP=ON && cmake --build build --target coyote-setup     # Windows, off by default
python tools/make_setup_layout.py <stage> <out> --setup-exe build/Coyote-Setup.exe
```
Zips are extracted with the `tar.exe` that ships with Windows 10+. Silent: `Coyote-Setup.exe /S /D=C:\Coyote /components=core,studio /path=1`.
`/uninstall` and `/repair` are accepted; uninstall also runs from Add/Remove Programs.

## Studio components (0.13.0)
Two Studio components: `studio` (the new Tauri Studio, `studio\CoyoteStudio.exe`) and `studioclassic` (the old Electron Studio, `studio-classic\CoyoteStudio.exe`, off by default). `tools/stage.sh <bin> <new-studio-dir> <stage> [vsix]` takes the new Studio folder; `COYOTE_STUDIO_CLASSIC_DIR` adds the old one. See [studio-next](studio-next.md).

## The Inno Setup installer
`installer/coyote.iss` is unchanged and is still what CI builds. The two use different uninstall entries: do not install both into the same folder.

## Status
Verified: the portable core (tests), the layout tool (generated manifest parses), mingw `-Wall -Wextra -Wshadow` syntax check of `main_win.cpp`.
**Not verified: any run on real Windows** (window look, DPI, download, tar extraction, registry edits, uninstall). It is not part of the MSVC CI build yet.
