# Coyote Setup (0.12.0): the Win32 bootstrapper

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
