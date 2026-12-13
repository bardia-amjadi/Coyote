# Coyote Studio

Coyote Studio is the editor for Coyote: projects and solutions, code editing with completion and diagnostics, build/run/debug, Git, a terminal, and a
**visual designer for Vision UI windows**. It lives in `studio-next/` (Tauri 2 shell, Rust backend, React + TypeScript front end).
The earlier Electron-based Studio (`studio/`, described in [studio.md](studio.md)) is legacy and no longer built.

> **Status:** verified on Linux only (unit tests, type checks, the real binary under Xvfb, screenshots against a mock backend). Not verified on Windows: WebView2, the installer bundle,
> the terminal (ConPTY), backslash paths in the real backend, native file dialogs. A real run/debug session through the Tauri backend was only exercised with the mock.

## How it is built

* **Shell:** Tauri 2 (a Rust process plus the system WebView, WebView2 on Windows): no bundled Chromium, so the installer stays small.
* **Rust backend** (`src-tauri/src`, no UI types, unit-tested): `toolchain` (finds coyote, pvm, cpm, cpx, cdt, coyote-llvm), `settings`, `project` (project files, tree), `search`, `actions` (check, format, run, workflows, cpm, library pack, new project), `debug`, `git`, `pty` (terminal), `vision` (reads and writes window XML for the designer).
* **Front end** (`src`): React 18, strict TypeScript, Vite, zustand, Monaco 0.52.2 (workers bundled, no CDN), xterm.js. The language service (`src/lang/`) was reused from the classic Studio.
* `src/api.ts` is the only place that calls Rust. Outside Tauri it uses `src/mock.ts` (a demo workspace), so the UI can be developed and screenshotted in a normal browser.

## What you can do

* **Start page:** a loading screen, then the start page: open or create a solution (Settings on the right); recent projects on the left (search, pin, remove, delete from disk after a confirmation).
* **New project (two steps):** choose the type (Console app, Library, Windows App (VUI)), then name, location and a template (Blank, Notepad, Calculator, Counter, Login form, Guess game, Multi-window ... and your own `.cytpl` files).
* **Projects and solutions:** every `.cyproj` below the opened folder is listed; *Switch Active Project* decides what Run/Build/Debug use. `.cysln` solutions are supported ([solutions](solutions.md)). Project files are XML (JSON still opens).
* **Editing:** tabs, split editors (`Ctrl+\`), breadcrumbs, completion, diagnostics while typing, format; `.xml.coy` is nested under its `.xml`.
* **Run and debug:** F5 / Ctrl+F5, breakpoints, stepping, stack, variables, program input from the Output panel. Build, restore, clean, pack libraries from the toolbar.
* **Navigation:** command palette `Ctrl+Shift+P`, quick open `Ctrl+P`, go to line `Ctrl+G`, symbols in file `Ctrl+Shift+.` and in workspace `Ctrl+T`. All shortcuts come from one list (`src/commands.ts`).
* **Source control:** status, stage/unstage/discard, commit, branches, history, side-by-side diff against HEAD. **Problems**, **Outline**, **Libraries** (add a `.lib` from a file, or a library project of the solution) and a real **terminal** panel.
* **Settings** (tabs): Appearance (nine themes, accent colour, interface and code font drop-downs, sizes, ligatures), Editor, Files, Toolchain, Import (template, solution, older project, library), Tester.
* **Toolbar:** new, open, save, build, restore, clean, run, debug, stop, step buttons, format, open in designer, toggle panels, split editor.
* **Tester mode** (Settings, or palette *Tester: Show Logs*): adds a Logs panel with every backend call, event and error, for bug reports.

## The Vision UI designer

Open a `windows/*.xml` file and press `Ctrl+Shift+V` (or the *Designer* button). **The designer is only a wizard for the XML file**: it edits the same text you can write by hand
([vision.md](vision.md)) through the editor's undo stack, and keeps your comments and blank lines.

* **Toolbox:** every control and layout container (Text, Input, Display, Data, Layout groups), plus the *components* of your project's `models/` folder (adding one also adds its `<Import>`). Click to add, or drag onto the window or into a container.
  Ready-made structures arrive with children: Grid (2x2 form), DockPanel (toolbar, status bar, content), Tabs (two tabs), Table (columns and rows), Tree, Toolbar, WrapPanel.
* **Canvas:** draws the controls with the design's colours; containers (StackPanel, Card, Panel, Toolbar, StatusBar, Grid, DockPanel, WrapPanel, Tabs, GroupBox) show their children. Drag a control to move it. Shows `$Model.X` bindings as `{X}`.
* **Property grid:** typed editors (text, number, yes/no, colour, list, handler name) for the selected control. It also offers what depends on the parent: `row`/`col`/`rowSpan`/`colSpan` inside a Grid, `dock` inside a DockPanel, `weight` inside stacks.
  A component's `allow`/`deny` lists decide which attributes it offers.
* **Design and styles:** pick the window's design or style pack (the pack's styles appear in a list for each kind of control). The canvas does not preview a pack's styles yet.
* **Editing:** duplicate `Ctrl+D`, delete, reorder `Alt+Up/Down`, zoom. Unknown elements are shown as red placeholders and are kept as they are.

Code: `src/components/Designer.tsx`, `src/lib/vxml.ts` (parse/serialize, toolbox, property specs; tests in `vxml.test.ts`), `src-tauri/src/vision.rs`.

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

## Tests

* `cd studio-next && npx tsc --noEmit && npx vitest run` (front end: paths, themes, designer XML round trip and toolbox, fuzzy matching, key matching).
* `cd studio-next/src-tauri && cargo test --offline` (toolchain discovery, settings, project files, search, runner, debug protocol, git, diagnostics, PTY, designer XML).
* CI: `.github/workflows/tests.yml`, job `studio-next` (type check, build, tests on Linux and Windows); `ci.yml`, job `windows-installer`, builds `CoyoteStudio.exe` for the setup.

## Not done yet

Multi-project builds from the GUI beyond the solution commands, find references / rename, Android, a pack-style preview in the designer, scroll views/menus in the designer (Vision does not have them yet).

## New File, file templates and the property grid (0.19.0)
* **New File** (toolbar, command palette, or right-click a folder → "New File in This Folder…") opens a dialog showing the folder, a grouped template list (Class, Program, Interface, Enum, Window XML + code, Style pack, Web server, Web client, TCP echo, JSON, Markdown, Text, Empty), a name and a "Creates:" preview. A Window template creates the `.xml` and `.xml.coy` pair and opens the designer.
* **Your own file templates:** "Save current file as file template" (command `file.saveAsFileTemplate`); `$name$` in the text is replaced by the new name. Stored in the setting `fileTemplates`.
* **Property grid:** every attribute of the selected control is listed (set or not; unset rows are dimmed, the ✕ removes one). Headers show set/total. Nothing is added from a menu any more.
* **Outline:** for `.xml` and `.xml.coy` files the Outline also lists the window's controls; a click opens the designer on it.
