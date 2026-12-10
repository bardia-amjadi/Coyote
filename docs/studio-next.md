# Coyote Studio (new): Tauri 2 + Rust + React/TypeScript (0.13.0, first version)

`studio-next/` is the next generation of Coyote Studio. The Electron Studio in `studio/` is **unchanged and still the shipped one**; nothing is replaced until the new one has been used on Windows.

## Why and how it is built

* **Shell:** Tauri 2 (a Rust process plus the system WebView: WebView2 on Windows). No bundled Chromium/Node, so the installer is far smaller.
* **Rust backend** (`src-tauri/src`, no UI types, unit-tested): `toolchain` (finds coyote/pvm/cpm/cpx/cdt/coyote-llvm), `settings`, `project` (`.cyproj`/`packages.json` read and patch, tree listing), `search` (file list, text search with regex), `actions` (check, format, run, workflows, cpm, library pack, new project), `debug` (the `pvm --debug` JSON-line protocol), `git` (CLI based), `term` (PTY, `portable-pty`), `diag`, `runner`. `lib.rs` has the thin `#[tauri::command]` layer and emits events (`run:out`, `run:err`, `run:exit`, `debug:event`, `term:data`, `term:exit`).
* **Front end** (`src`): React 18, TypeScript (strict), Vite, zustand, Monaco 0.52.2 (bundled workers, no CDN), xterm.js. The Coyote language service (`src/lang/langindex.js`, `editor-lang.js`) is the **same code as the old Studio**.
* `src/api.ts` is the only place that calls Rust. Outside Tauri it falls back to `src/mock.ts` (a demo workspace), so the UI can be developed and screenshotted in a normal browser.

## Features

Parity with the old Studio: open folder/project, explorer (with `.xml.coy` nested under `.xml`), tabs, completion/diagnostics/format, run (F5 / Ctrl+F5), build/clean/restore/pack, debugger (breakpoints, step, stack, variables, input), Output panel with an input line, Problems, project properties page, settings page, themes, New Project (Console App, Library, Windows App (VUI)).

New in this version:

* **Vision UI designer** (`Ctrl+Shift+V`, or the *Designer* button on a `windows/*.xml`): toolbox (drag or click), outline, canvas that draws Label/Button/TextBox/CheckBox/StackPanel with the style attributes, property editor, drag to move, duplicate (Ctrl+D), delete, reorder (Alt+Up/Down), zoom. It edits the XML text through the editor's undo stack and keeps comments and blank lines. Shows `$Model.X` bindings as `{X}`.
* **Command palette** (`Ctrl+Shift+P`), **quick open** (`Ctrl+P`), go to line (`Ctrl+G`), symbols in file (`Ctrl+Shift+.`) and in workspace (`Ctrl+T`). All shortcuts come from one list (`src/commands.ts`).
* **Source control**: status, stage/unstage/discard, commit, branches (switch/create), history, side-by-side diff of a file against HEAD.
* **Problems** panel and status-bar counts, **Outline** view, **Libraries** view.
* **Split editor** (`Ctrl+\`, two groups, drag tabs between them), breadcrumbs.
* **Terminal** panel (real shell in a PTY, several tabs).
* **Themes**: Midnight, Daylight, Graphite, Ocean, Solarized Dark, High contrast, plus an accent color; the editor theme follows.
* **Several projects in one folder ("solution", first step)**: every `.cyproj`/`packages.json` below the opened folder is listed in the Project view; *Switch Active Project* decides what Run/Build/Debug and the language service use.

## Tester mode

*Settings > Tester mode* (or the palette: *Tester: Show Logs*) adds a **Logs** tab to the bottom panel and a TESTER badge in the status bar. The log holds every backend call (command, arguments, result, time), every event from Rust (run output, exit, debugger), console messages and uncaught errors, newest last, with a level filter and a text filter. **Copy report** puts one text on the clipboard (Studio and WebView version, toolchain and tool versions, settings, open tabs, problems, last Output lines and the whole log); **Save report…** writes the same text to a file. If something fails while you test, paste the report into the chat. Capturing is always on in memory (last 4000 lines); the switch only shows it. File contents and terminal text are never logged.

## In the installer and in CI (0.13.0)

* **Installer (`installer/coyote.iss`, built by `ci.yml`):** the component *Coyote Studio* is now the new Studio (`{app}\studio\CoyoteStudio.exe`, so shortcuts, the `.coy` association and "Start Coyote Studio" are unchanged). The old Electron Studio is the optional component *Coyote Studio (classic)* in `{app}\studio-classic\` with its own Start menu entry (off by default, not in the Full type). An update replaces `{app}\studio` completely, so the old Electron files are removed from it.
* **Win32 setup (`installer/bootstrapper`):** `tools/make_setup_layout.py` makes the same two components (`studio`, `studioclassic`).
* **`ci.yml`, job windows-installer:** builds the new Studio with `npx tauri build --no-bundle` (Rust stable from the runner, Node 20), copies `coyote-studio.exe` as `CoyoteStudio.exe` and stages it with `tools/stage.sh` (`COYOTE_STUDIO_CLASSIC_DIR` = the old Studio build).
* **`tests.yml`, job studio-next:** type check + build, `npm test`, `cargo test --locked`, `cargo build --locked` on Linux (must pass) and Windows (may fail until its first green run, then remove `continue-on-error`).
* **WebView2:** the Studio window uses the Microsoft Edge WebView2 runtime (part of Windows 11 and current Windows 10). The Inno installer checks for it after installing and shows a message with the download link when it is missing. The classic Studio does not need it.
* **Not verified:** none of these CI/installer steps has run (no Windows, no Inno Setup here). `stage.sh` and `make_setup_layout.py` were run on Linux with dummy files; the workflow files were only parsed as YAML.

## Build and run

```
cd studio-next
npm install
npm run dev            # browser only, uses the mock backend: http://localhost:1420
npx tauri dev          # the real app (needs the Rust toolchain; Linux also needs webkit2gtk-4.1 and gtk3 dev packages)
npm test               # front end unit tests (vitest)
cd src-tauri && cargo test   # Rust tests
npm run package:win    # = tauri build; NSIS installer under src-tauri/target/release/bundle/nsis (run on Windows)
```
`COYOTE_BIN=<folder with coyote, pvm, ...>` or *Settings > Toolchain* tells Studio where the tools are. `cargo` needs `Cargo.lock` as shipped: tauri 2.11.5 only works with the matching helper crates `tauri-macros`/`tauri-codegen`/`tauri-build` 2.6.3 and `tauri-utils` 2.9.3 (the newer ones, 2.8.x/2.11.x, do not compile against it: the Windows build failed with a missing `default_window_icon_from_app_icon_resource`). Update them only together, with a Windows build to prove it. Keep the npm packages `@tauri-apps/api`/`cli` on the same 2.11 line.

## Verified and not verified

Verified on Linux: `cargo test` (22 tests), `tsc --noEmit` (strict), `vitest` (17 tests), `vite build`, `cargo build` of the app, and the real binary started under Xvfb (loads the UI, talks to the Rust backend, reports the missing toolchain). The UI was checked with Playwright screenshots against the mock backend (welcome, editor, designer, palette, settings, git, split editor, terminal, light theme).

**Not verified:** anything on Windows (WebView2, the NSIS bundle, ConPTY terminal, paths with backslashes in the real backend, file dialogs); a real run/debug session of a Coyote program through the Tauri backend (the backend logic is tested, the end-to-end path was only exercised with the mock); the Vision designer on every possible window XML (unknown tags are shown as red placeholders; only the five basic controls are drawn); Git operations in the GUI against a real repository (the Rust git module is tested, the GUI was seen with mock data); `tauri dev` hot reload. CI does not build `studio-next` yet (add a job to `tests.yml`, not `ci.yml`).

## Not done yet (later rounds)

Real multi-project solutions (a solution file, build order, project references), Vision designer: more controls, resize handles, binding/handler helpers, find references / rename, the app window of the old Studio (replaced by the Output panel with an input line), Android.

## 0.15.0: start page, new-project wizard, settings
* **Splash and start page.** Studio opens on a loading screen, then the start page: Open a solution, Create a solution, Settings on the right; recent projects on the left (search, pin, remove from list, delete from disk after a confirmation; right click or the row buttons). Pinned projects stay on top. "Back to the workbench" returns to the IDE. Opening a folder or project from the start page goes to the IDE.
* **New Project is two steps.** Step 1 the type (Console app, Library, Windows App (VUI)); step 2 name, location and a template of that type (built in: Blank, plus Notepad, Calculator, Counter, Login form, Guess game ... depending on the type; your own `.cytpl` files appear too).
* **Context menus work.** The 0.14.0 menu closed on mouse press before the click arrived; fixed (`components/ui.tsx`).
* **Settings has tabs:** Appearance (nine themes, accent, interface font and code font drop-downs with a Custom option, sizes, ligatures), Editor, Files, Toolchain, Import (template, solution, older project, library), Tester.
* **Libraries side bar:** "Add library from file..." copies a `.lib` into `<project>/.coyote/libs` and adds it to `requires`; libraries of the open solution can be added with one click (only the name is required; the solution build packs them first).
* **Project files are XML** ([projects.md](projects.md)); JSON projects still open and are rewritten as XML on the next save. The classic Electron Studio cannot read XML projects.

## Toolbar (0.16.0)
A row of icon buttons under the title bar: new, open, save, save all, build, restore, clean, run, debug, stop, continue/step over/into/out, format, open in Vision Designer, toggle side bar/panel, split editor. Each button runs a command from `commands.ts` and is disabled when it does not apply.


## 0.17.0
The designer has a component palette (controls, your components, imported packs), a property grid that respects each component's `allow`/`deny`, drag and drop, and reads/writes the new `<Style>`, `<Component>`, `<Import>` XML (`src/lib/vxml.ts`, `src-tauri/src/vision.rs`). The old Electron Studio is no longer built. Not verified on Windows.
