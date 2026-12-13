# Glossary

Words used across the Coyote documents, in alphabetical order. Each entry says what the thing is and where to read more.

**`.coy`**: a Coyote source file. The first line may be `namespace A.B`. See [language](language.md).

**`.cyproj`**: a project file (XML; older JSON ones are still read). Names the project, its type, entry file, libraries and output. See [projects](projects.md).

**`.cysln`**: a solution file: several projects built together, with a startup project. See [solutions](solutions.md).

**`.cytpl`**: a project template in one file. `cpm template` manages them. See [templates](templates.md).

**`.lib`**: a library file: a bundle of Coyote *source*, not machine code. `use "Name"` brings its public names into a file. See [libraries](libraries.md).

**Bundled executable**: an `.exe` made of the PVM plus your program. `coyote-llvm` produces one when the program is outside the native subset. See [llvm](llvm.md).

**cdt**: "Coyote developer tools": `check`, `fmt`, `tokens`, `ast`, `doctor`. See [cdt](cdt.md).

**Community**: library family built only from Standard features (never `hand:`); compiled into your program. Example: `Community.Text` (Regex).

**Component (Vision)**: a reusable piece of window XML that you define in `models/` and use as an element. See [vision](vision.md#styles-designs-and-components).

**Component (installer)**: an optional feature of the setup program (Studio, Vision UI, a design pack ...). Not the same as a Vision component.

**cpm**: the package and project manager: dependencies, lock file, `init`, templates, solutions, `stamp`. See [cpm](cpm.md).

**cpx**: the project executer: runs a project's workflows (`build`, `start` ...). See [cpx](cpx.md).

**Design**: the colours, font and spacing of a window (`Material`, `Dark` ...). A *design pack* adds named styles too. See [vision](vision.md#styles-designs-and-components).

**Designer**: the visual window editor in Coyote Studio. It is only a wizard for the window's XML file: it reads and writes the same XML you can write by hand.

**Gen One**: the 1.x plan: Android + Windows apps with Vision UI, solutions, a better Studio. See [roadmap-to-1.0](roadmap-to-1.0.md).

**Handler**: a function connected to an event by name: `onClick="Save"` with `here.Handle("Save", fn)`. See [vision](vision.md#bindings-and-events).

**`hand:`**: declares a *host function* that the VM provides (`hand:text length(string s): int`). Library authors use it; programs normally use `Standard`.

**Headless backend**: the Vision UI backend without a screen (used on Linux and in the tests). The same code runs; `app.Run()` ends when no event is pending.

**Host**: what the VM provides to a program: files, console, time, windows ... Programs reach it through `hand:` and `mouth:` declarations and the Standard library.

**LLVM backend** (`coyote-llvm`): turns ML into native code through clang for a subset of the language. Native programs must behave exactly like the PVM. See [llvm](llvm.md).

**ML**: "Middle Language", the textual, versioned intermediate language between the compiler and the VM (version 5 to 12 today). See [ml-spec](ml-spec.md).

**Model (Vision)**: the named values of a window. `$Model.Counter` in XML reads it; `Model.Set` redraws the window.

**Monomorphization**: how generics work: the compiler makes one copy of the generic code per set of type arguments. See [language](language.md#generics).

**`mouth:`**: declares a host *variable* (read-only unless stated), the counterpart of `hand:`. Example: `mouth:sys exception {get;}`.

**Namespace**: a dotted name (`MyApp.Models`) that groups declarations. `use "MyApp.Models"` imports one.

**PVM**: "Pixel Virtual Machine": loads, verifies and runs ML. The reference implementation of the language's behaviour.

**Setup program**: `Coyote-Setup-<version>.exe`, a Tauri app that installs Coyote. See [installer](installer.md).

**Standard**: the standard library (`use "Standard"`): text, collections, files, JSON, XML, time, processes ... See [libraries](libraries.md).

**Stamp**: writing an icon and version information into a Windows `.exe` (`cpm stamp`). See [cpm](cpm.md).

**Studio**: Coyote Studio, the editor (`studio-next/`, Tauri 2 + Rust + React). See [studio-next](studio-next.md).

**Style (Vision)**: a named bundle of attributes for one kind of control: `<Style ns="Material.Label" base="x:Label">`. See [vision](vision.md#styles-designs-and-components).

**Vision UI**: the GUI framework: windows in XML, code in a Coyote class, native Windows controls. See [vision](vision.md).

**Workflow**: a named list of steps in a project (`build`, `start`, ...), run with `cpx`.

**`Standard.Net`**: TCP, UDP, HttpClient and HttpListener, in the PVM and native. See [net](net.md).

**Pop-up**: a small Vision window run by `Dialogs.Prompt/Ask/Error/Warning/Toast/Progress`. See [vision](vision.md).
