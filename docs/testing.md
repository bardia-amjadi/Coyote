# Testing

Coyote has a regression suite (`tests/`), verification apps for Windows (`selftest/`) and unit tests inside Studio, the setup program and the Rust tools.
This page says what each one checks, how to run it, and how to add a test.

## The main suite: `tests/run.sh`

It runs the real binaries, so build first:

```
cmake -S . -B b -DCMAKE_BUILD_TYPE=Release && cmake --build b --parallel 8
bash tests/run.sh b                  # everything; the last line is "== N passed, M failed" and the exit code is M
bash tests/run.sh b vision           # only tests whose name contains "vision"
bash tests/run.sh b --gc-stress      # also run each case with the garbage collector forced before every allocation (slow)
bash tests/run.sh b --native         # also compare native (coyote-llvm) output with the PVM (needs clang)
bash tests/run.sh b NAME --bless     # rewrite NAME's expected output from the current output: read the diff before you keep it
```

Edits to `stdlib/` or `vision/` need `cmake --build b` first (the libraries are compiled into the build). Line endings are ignored when comparing output.

### What it checks (in the order it runs)

| Section | Files | A test passes when |
|---|---|---|
| cases (PVM) | `tests/cases/NAME.coy`, `NAME.out`, optional `NAME.in` (stdin), `NAME.rc` (expected exit code) | `coyote run` prints exactly `NAME.out` (and, with `--gc-stress`, the same under forced collection) |
| projects | `tests/projects/NAME/` (several files + `expected.out`) | the multi-file program (namespaces) prints `expected.out` |
| solutions | `tests/solutions/NAME/` (`.cysln` + projects) | `cpx start` prints `expected.out`, or `cpx check` fails with the lines of `expected.err` |
| network | `tests/cases/net_tcp_udp.coy`, `tests/net/` | TCP/UDP, HTTP server+client (PVM and `--native` executables) give the expected output; the download-manager template's driver passes |
| native vs PVM | `tests/run.sh <build> --native`: every `tests/cases/*.coy` (including Vision, net, process) and the five sample apps are built with coyote-llvm and must print the same | needs clang and clang++ |
| sample apps | `tests/apps/NAME/` (Todo, Contacts, Settings, Chat, Stopwatch: the app's window + `src/drive.coy` + `expected.out`) | the driver clicks and types through the real window code headless and prints `expected.out` |
| vision binding / jobs / forms | `tests/cases/vision_binding.coy`, `vision_jobs.coy`, `vision_forms.coy` | BindingList in tables, time-sliced jobs and `After`, validation, default/cancel buttons, tab order, missing handlers |
| vision menus | `tests/cases/vision_menus.coy` | menu bar, shortcuts, context menus, ShowDialog, tree check boxes, TimePicker, SplitPanel |
| websocket | `tests/cases/net_websocket.coy` | RFC 6455 handshake and SHA-1 vectors, masked frames, 70 000-byte message, ping, close |
| vision tools | `tests/cases/vision_tools.coy` | SetDesign (colors follow), animation curves and a real run, test recorder |
| vision reload | `tests/cases/vision_reload.coy` | Reload/ReloadText keep model, handlers and design; broken files roll back; ReloadJob watching a file |
| vision image/chart | `tests/cases/vision_image_chart.coy` | Chart.Render BMP bytes, Chart/Image controls, tooltips |
| router | `tests/cases/net_router.coy` | patterns, 404/405/500, a request over a local socket |
| vision popups | `tests/cases/vision_popups.coy` | Prompt/Ask/Toast/Progress, timer and new events in headless mode |
| project templates | (generated) | `cpm template` export/import/show/remove round-trips |
| built-in templates | (generated) | every built-in template is created, then run or packed |
| XML project files | (generated) | XML `.cyproj`/`.cysln` read and write, `cpm convert`, bad XML gives line numbers, JSON is still read, application section, `cpm stamp --dry-run` |
| Vision design packs | `vision/styles/*.xml` | every pack parses, is imported by a window and styles it; `tools/make_style_packs.py --check` |
| website | `tools/make_site.py`, `tools/check_docs.py` | the site builds (skipped when Python's `markdown` is not installed) and every relative link and `#anchor` in the Markdown docs resolves |
| learning lessons | `docs/learn/*.md` | every runnable `coy` block in the lessons compiles and runs |
| errors | `tests/errors/NAME.coy`, `NAME.err` | `coyote check` fails and every non-empty line of `NAME.err` appears in the diagnostics |

The Vision UI tests run on the **headless backend** (no screen): `vision_parsers`, `vision_window` (layout dump, bindings, events, window-file errors), `vision_controls`, `vision_styles`,
`vision_dialogs`, `vision_layout` (Grid, DockPanel, WrapPanel, Tabs, Table, Tree, weights, margins). The `Dump()` of a window is a text picture of the layout, which is what these tests compare.

### Adding a test

* A new language or library feature: one case in `tests/cases/` and, when there are new error messages, one in `tests/errors/`. Keep them deterministic (no clock, random numbers or machine paths), small and fast.
* Write the program, run it, **read the output yourself**, then `--bless` it. Never bless without reading.
* A new Vision UI control or layout: extend `vision_layout` (or add a case) and look at the `Dump()` numbers.
* The suite does not cover Windows-only code, Studio or the VS Code extension; those have their own tests below.

## Other tests

| What | Command | Covers |
|---|---|---|
| Studio front end | `cd studio-next && npx tsc --noEmit && npx vitest run` | paths, themes, designer XML round trip and toolbox, fuzzy matching, key matching |
| Studio backend | `cd studio-next/src-tauri && cargo test --offline` | toolchain discovery, settings, project files, search, runner, debug protocol, git, PTY, designer XML (`vision.rs`) |
| Setup program | `cd installer-app/src-tauri && cargo test --offline`; `cd installer-app && npx tsc --noEmit` | payload reader behind an .exe, damaged entries, path escapes, install with dependencies, uninstaller stub, PATH edits, the Python payload builder |
| Win32 bootstrapper (legacy) | `installer/bootstrapper/tests/run.sh` | the old portable setup core |
| Version numbers | `node tools/version.js check` | every manifest has the version in `VERSION` |

## Verification apps for Windows: `selftest/`

`selftest/run-selftest.bat` (or `.sh`) runs everything that does not need a person and writes `selftest-report.txt`: the conformance suite on the PVM, with GC stress and as native executables,
the self-test apps (`SelfTest`, `SelfTestSystem`, `SelfTestVision`, `SelfTestUi`) and the `cpx` project flow. It is how Windows-only behaviour gets verified. See [windows-verification.md](windows-verification.md).

## In CI

`.github/workflows/tests.yml`: job `suite` (build and run `tests/run.sh` plain and with `--gc-stress` on Windows and Linux, plus the native comparison), job `studio-next`, job `setup-app`.
`ci.yml` builds the release (toolchain on several platforms, VS Code extension, the Windows setup, the website). **None of these workflows has run on GitHub yet.**
