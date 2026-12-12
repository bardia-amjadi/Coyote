# Installing Coyote: the setup program

Coyote is installed by **one file: `Coyote-Setup-<version>.exe`**. It is a small Tauri app (`installer-app/`: Rust + React) that looks like Coyote Studio
and uses the same themes. CI builds it and attaches it to the release. There is nothing else to install first except the Microsoft Edge **WebView2** runtime,
which is part of Windows 11 and current Windows 10.

> **Status:** the setup's logic (zip reader, component selection, file extraction, PATH edits, uninstaller) is tested on Linux. The Windows-only parts
> (`installer-app/src-tauri/src/win.rs`: registry, shortcuts, file associations) have **never been compiled or run on Windows**, and neither has the CI job that builds the setup.

## What the user sees

Six pages: **Welcome**, **Theme**, **Components**, **Location**, **Install**, **Finish**.

* **Theme** comes first: pick a theme, accent colour and fonts. The setup restyles itself at once, and the choice is written to Studio's `settings.json`, so Studio starts in the same look.
* **Components** are the optional features of Coyote (not to be confused with Vision UI "components", which are reusable controls). Dependencies are selected automatically.
* **Location**: the default is `%LOCALAPPDATA%\Coyote` (per user, no administrator needed).
* **Install** copies the files and then registers Coyote: Add/Remove Programs entry, `uninstall.exe`, file associations for `.coy`, `.cyproj`, `.cysln` and `.cytpl`, PATH, Start menu and desktop shortcuts (each is a task you can untick).

Uninstall: Add/Remove Programs runs `uninstall.exe --uninstall` (the same program without the payload).

## The components

| Id | What | Default |
|---|---|---|
| `core` | compiler, PVM, `cpm`, `cpx`, `cdt`, the standard libraries, docs, samples (required) | on |
| `native` | LLVM/clang for native programs (about 300 MB) | on |
| `studio` | Coyote Studio (the new Tauri one) | on |
| `vision` | Vision UI: `visionui.lib`, the Material and Bootstrap packs, the *Windows App (VUI)* project type | off |
| `vscode` | the VS Code extension | off |
| `pack-<name>` | one extra design pack for Vision UI each (Fluent, Nord, Solarized, Dracula, Sunset, Midnight); needs `vision` | off |

Each component is one zip in the setup's payload. A component whose entry in `components.json` has a `url` would be downloaded, but this setup has **no HTTPS client**
(no new crates were added), so it shows such a component as "not included in this setup". Ship everything in the payload.

## How the setup file is made

```
tools/stage.sh <bin-dir> <studio-dir> <stage-dir> [vsix]                  # collect the files to ship
python3 tools/make_setup_layout.py <stage> <out> --setup-exe <stub.exe>   # one zip per component + components.json
python3 tools/make_setup_payload.py ...                                   # stub .exe + payload zip = Coyote-Setup-<version>.exe
```

`.github/workflows/ci.yml`, job `windows-installer`, does this on Windows: builds the toolchain, builds Studio (`tauri build --no-bundle`), packages the VS Code extension,
downloads llvm-mingw (clang), stages everything, builds the setup and uploads the artifact `coyote-setup`; the `release` job attaches it. `tests.yml` (job `setup-app`) builds and tests the setup on Linux and Windows.
The setup reads its payload from the end of its own `.exe` (or `payload.zip` next to it, for testing).

| Part | Role |
|---|---|
| `src-tauri/src/payload.rs` | zip reader (stored and deflate, CRC checked, no zip64, path-escape checks), works behind an `.exe` |
| `manifest.rs`, `install.rs`, `pathedit.rs` | `components.json`, selection with dependencies, extraction with progress, uninstaller, Studio settings merge, PATH edits |
| `win.rs` (Windows only) | registry, shortcuts, PATH (REG_EXPAND_SZ) |
| `src/` | the React pages (`mock.ts` answers in a plain browser for development) |

Run its tests: `cd installer-app/src-tauri && cargo test`, `cd installer-app && npx tsc --noEmit`.

## What is no longer built

The old **Inno Setup** installer (`installer/coyote.iss`), the old **Win32 bootstrapper** (`installer/bootstrapper/`) and the old **Electron Studio** (`studio/`) are still in the repository
but are not built by CI and not shipped. They can be deleted once the new setup has been tried on Windows.

## Verified and not verified

Verified (Linux): the Rust core (payload reader, selection, install, uninstaller stub, PATH edit, the Python payload builder), type checks, and the pages by screenshots with the mock backend.
**Not verified:** a Windows build, `win.rs`, WebView2 on a clean machine, a real install and uninstall, file associations, the CI job.
