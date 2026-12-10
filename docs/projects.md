# Projects and the `.cyproj` file

A Coyote project is a folder with a **project file**:

* `<Name>.cyproj` — the project file used by Coyote Studio (like `MyApp.csproj`): `MyApp/MyApp.cyproj`.
* `packages.json` — the same format, still supported everywhere. If both exist, `packages.json` wins.

Since 0.15.0 new project files are **XML** (see below). Old JSON files, and `packages.json`, are still read everywhere; `cpm convert` turns JSON into XML. Both forms are validated by `cpx check` (schema version 1). `cpx`, `cpm`, `coyote lib pack` and `use "package"` all
find the project file in a project folder (`packages.json` first, otherwise the first `*.cyproj` by name).
`cpm init MyApp --cyproj` creates a `.cyproj` project (`cpm init MyApp` still creates `packages.json`).

## MyApp.cyproj (XML, 0.15.0)

```xml
<?xml version="1.0" encoding="utf-8"?>
<Project schemaVersion="1" name="MyApp" version="1.0.0" type="app" projectType="windows-app-vui" entry="src/main.coy">
  <Description>My first Coyote app</Description>
  <Output directory="bin" name="MyApp" kind="native" mode="auto" keepUnused="false" />
  <Run><Arg>--verbose</Arg></Run>
  <Requires><Library>Core</Library></Requires>
  <Dependencies><Dependency name="util" path="../util" /></Dependencies>
  <Workflows>
    <Workflow name="check"><Step>cdt check src</Step></Workflow>
    <Workflow name="all"><Step ref="check" /><Step><Arg>coyote</Arg><Arg>build</Arg></Step></Workflow>
  </Workflows>
  <Editor tabSize="4" />
</Project>
```

The XML maps one to one onto the JSON below: attributes of `<Project>` are the scalar keys, `<Output>`/`<Run>`/`<Requires>`/`<Dependencies>`/`<Workflows>` the
objects and lists (`<Step ref="x">` is the JSON step `"@x"`; a step with `<Arg>` children is a JSON array of arguments; a `<Dependency>` with only `version` is the short string form).
Unknown elements and attributes are errors that name the line, like unknown keys in JSON. Comments, `<?xml?>`, CDATA and entities are accepted.
The first non-blank character decides the reader: `<` is XML, anything else JSON. The C++ tools (`src/pkg/projectxml.cpp`) and Studio's Rust side (`projectxml.rs`) use the same mapping.
Studio writes XML when it saves a project; **the old Electron Studio (`studio/`) only reads JSON** and cannot open XML projects. Solutions (`.cysln`) are XML too:
`<Solution schemaVersion="1" name="Suite" startup="App"><Project path="App/App.cyproj" /></Solution>`.

## The same project in JSON (still read)

```json
{
  "schemaVersion": 1,
  "name": "MyApp",
  "version": "1.0.0",
  "type": "app",
  "entry": "src/main.coy",
  "description": "My first Coyote app",
  "output": { "directory": "bin", "name": "MyApp", "kind": "native", "mode": "auto", "keepUnused": false },
  "run": { "args": [] },
  "requires": [],
  "dependencies": {},
  "workflows": {}
}
```

| Key | Meaning |
|---|---|
| `name`, `version` | project identity (`name`: letters, digits, `-`, `_`, `.`) |
| `type` | `"app"` (runnable) or `"library"` (packed into a `.lib`, see [libraries.md](libraries.md)) |
| `entry` | the `.coy` file where the program starts (default `app.coy`) |
| `description` | free text |
| `output.directory` | where **Build** writes its result, relative to the project (default `bin`) |
| `output.name` | file name without extension (default: the project name) |
| `output.kind` | `"native"`: an executable (`MyApp.exe`); `"ml"`: a `.ml` file for the PVM |
| `output.mode` | native builds only: `"auto"` (real native code when the program fits, otherwise a bundled executable), `"bundle"` (always bundled), `"native-only"` (fail when the program does not fit) — see [llvm.md](llvm.md) |
| `output.keepUnused` | `true` keeps methods that are never called (see *Dead-code removal* in [compiler.md](compiler.md)) |
| `run.args` | arguments the program receives when started (`Environment.Arg`) |
| `requires`, `dependencies`, `workflows` | as in `packages.json` ([cpx.md](cpx.md), [cpm.md](cpm.md)) |

**How the settings are used.** When a project has an `output` section, its default workflows are:

* `build` — `coyote build <entry>` and, for `"native"`, `coyote llvm` writing `<directory>/<name>[.exe]`; for `"ml"` the
  `.ml` file goes straight to `<directory>/<name>.ml`;
* `start` — `coyote run <entry> -- <run.args>` (every permission, like Studio's Run).

You decide *what* a build produces in the project file — not with buttons: Studio's **Build** button, `cpx build` and
CI all read the same settings. Declaring your own `build` or `start` workflow replaces the default one.
Without an `output` section (a plain `packages.json`) the old defaults apply: `build` writes `.coyote/out/<entry>.ml`.

## projectType (0.12.0)

Optional key: `"console-app"`, `"library"` or `"windows-app-vui"` (Vision UI app, see `docs/vision.md`). Tools use it to pick templates and
tree behavior (a `X.xml.coy` file is shown under `X.xml`); the build does not depend on it.

## Namespaces and the project folder

The folder that holds the project file is also the **namespace root**: `use "MyApp.Models"` finds the files under it whose first line is
`namespace MyApp.Models` (see [language](language.md)). `File > New Project` and `cpm init` start the entry file with `namespace <ProjectName>`
only when you write it yourself; existing programs without a namespace keep working.

## Coyote Studio: Project Manager

`View > Project Manager` (Ctrl+Shift+J) shows the open project:

* the **project tree** (source files, with the entry file marked), with *New file / New folder / Rename / Delete / Set as
  entry point* in the context menu;
* **Properties**: every key above as a form — saved into the `.cyproj` file when you press *Save* (comments and unknown
  keys of your own, such as `editor`, are preserved);
* **Build** (uses the output settings), **Rebuild**, **Clean** (removes `.coyote/out` and the output file),
  **Run**, **Debug**, and **Open output folder**.

`File > New Project` creates `<Name>/<Name>.cyproj` with `src/main.coy`. Opening a folder (or the `.cyproj` file itself)
opens the project.

## Solutions and templates (0.14.0)

Several projects can be grouped in a `.cysln` solution ([solutions](solutions.md)); a project can be saved as a `.cytpl` template and new projects created from it ([templates](templates.md)).

## Application properties (0.16.0)

`<Application assemblyName="MyApp" title="My App" company="Acme" product="Suite" version="1.2.3.4" fileVersion="1.2.3.4" copyright="..." trademark="" description="" comments="" icon="logo.ico"/>` (JSON: the `"application"` object). `assemblyName` is the file name of the built program; the rest is the version information shown in Explorer's Properties window, and `icon` (.ico or .png, relative to the project) is the program icon. The build runs `cpm stamp` after linking. Studio: Project page, "Application" card.


## Vision UI folder layout (0.17.0)
`src/` code, `windows/` window XML, `models/` components, `styles/` installed style packs. `cpm init --vision` creates it.
