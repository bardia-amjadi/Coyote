<p align="center">
  <img src="assets/brand/cayote-logo-showcase.png" alt="Coyote logo" width="420">
</p>

# Coyote

**Coyote is a small, readable programming language with its own toolchain**: a compiler, a virtual machine, a package manager,
a native Windows GUI framework (Vision UI) and an editor with a visual window designer (Coyote Studio). Source files end in `.coy`.

```
use "Standard"

class Animal {
    field string name
    constructor(string n) { name = n }
    method Speak() : string { return name + " makes a sound" }
}

var pets = [new Animal("Rex"), new Animal("Tom")]
in (var p of pets) {
    Shell.PrintLine(p.Speak())
}
```

## Try it in two minutes

You need CMake 3.20+ and a C++17 compiler (GCC, Clang or MSVC). Nothing else.

```
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel
./build/coyote run samples/hello.coy          # compile and run
```

Make your own project and a window app:

```
mkdir MyApp && cd MyApp
../build/cpm init MyApp --vision              # creates the project in the current folder: a counter window
../build/coyote run src/main.coy              # Windows shows a real window; other systems run it headless
```

## Where to read next

| You want to... | Read |
|---|---|
| **learn the language** step by step | [docs/learn](docs/learn/01-hello.md) (7 short lessons) or the website built from it |
| look something up | [Language reference](docs/language.md), [Libraries](docs/libraries.md), [Glossary](docs/glossary.md) |
| build a Windows app | [Vision UI](docs/vision.md) |
| understand the projects and tools | [Projects](docs/projects.md), [cpm](docs/cpm.md), [cpx](docs/cpx.md), [cdt](docs/cdt.md), [Solutions](docs/solutions.md), [Templates](docs/templates.md) |
| **work on Coyote itself** (human or AI) | [AGENTS.md](AGENTS.md), [Architecture](docs/architecture.md), [Testing](docs/testing.md) |
| find any document | [docs/index.md](docs/index.md) |

## What is in this repository

| Part | Folder | What it is |
|---|---|---|
| Compiler `coyote` | `src/compiler` | `.coy` to ML (a textual, versioned intermediate language) |
| Virtual machine `pvm` | `src/pvm` | verifies and runs ML, garbage collector, debugger, host functions |
| Native backend `coyote-llvm` | `src/llvm` | ML to native code through clang (a subset; otherwise it bundles the VM into the program) |
| Tools `cpm`, `cpx`, `cdt` | `src/pkg`, `src/cpx`, `src/cpm`, `src/cdt` | packages and project files, workflows, check/format |
| Standard library | `stdlib/` | `Standard.*` and `Community.*`, written in Coyote |
| Vision UI | `vision/` | the GUI library, style packs; Win32 backend in `src/pvm/host_ui.cpp` |
| Coyote Studio | `studio-next/` | the editor: Tauri 2 + Rust + React (a legacy Electron one is in `studio/`, no longer built) |
| Setup program | `installer-app/` | one `Coyote-Setup-<version>.exe` that looks like Studio (Tauri) |
| Tests | `tests/`, `selftest/` | regression suite (`tests/run.sh`) and verification apps for Windows |
| Docs and website | `docs/`, `tools/make_site.py` | all documentation; the website for GitHub Pages is generated from it |

## What works and what does not (honest status)

Everything below was **built and tested on Linux** (the full suite: `bash tests/run.sh build`). The author has **not yet been able to run
the Windows-only parts on real Windows**, and the GitHub Actions workflows have **never run**. Treat these as unverified:

* the native Win32 controls and dialogs of Vision UI (Table, Tree, Tabs, date picker, file dialogs ...),
* the setup program on Windows (registry, shortcuts, WebView2), `cpm stamp` (icon and version info in an `.exe`),
* the workflows in `.github/workflows` (`ci.yml`, `tests.yml`, `pages.yml`),
* the native (LLVM) backend on Windows, and the VS Code extension (never loaded in VS Code).

Known language limits: no generic methods inside classes; no compiled libraries (a `.lib` is a source bundle); the native backend covers a subset.
The full, current list is in [docs/HANDOFF.md](docs/HANDOFF.md).

## Contributing and license

Humans and AI assistants: start with [AGENTS.md](AGENTS.md). No license has been chosen yet; add a `LICENSE` file before publishing.
