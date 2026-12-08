# Solutions (0.14.0)

A **solution** groups several projects that are built and run together. It is one file, `<Name>.cysln`, next to the project folders.

```json
{ "schemaVersion": 1, "name": "Suite", "projects": ["App", "libs/Core"], "startup": "App" }
```

| key | meaning |
|---|---|
| `schemaVersion` | always `1` |
| `name` | the solution's name |
| `projects` | project folders (or project files), relative to the `.cysln`, written with `/`, no `..` |
| `startup` | optional: the app project that `start` runs. Without it the only app project is used |

Unknown keys are errors, as in project files.

## References between projects

A project uses another project of the solution by listing it in `requires` of its `.cyproj`:

```json
"requires": ["Core"]
```

`Core` must be a **library** project of the solution (`"type": "library"`). The solution builder

1. orders the projects so every library comes before the projects that need it (a circle is an error: `projects reference each other in a circle: A -> B -> A`),
2. packs each library with `coyote lib pack` into `<solution folder>/.coyote/libs/<name>.lib`,
3. builds or runs the app project. `use "Core"` finds the packed library because the compiler looks in `.coyote/libs` of every folder above the project.

## Commands

`cpx` works on a solution when the folder has no project file and exactly one `*.cysln`, or with `-S <file>`:

| command | does |
|---|---|
| `cpx check` | validates the solution file and every project in it |
| `cpx list` | lists the projects, build order and startup project |
| `cpx build` | packs the libraries and builds every project |
| `cpx start` | builds the startup project's libraries (and it) and runs it |
| `cpx <workflow>` | runs that workflow in every project that has it |

`cpm` edits the file (run in the solution folder or with `-C`):

```
cpm sln new Suite App libs/Core     # creates Suite.cysln
cpm sln add Tools/Tool.cyproj       # validates; the file is restored when the result is invalid
cpm sln remove Core                 # refused while another project requires it
cpm sln startup App                 # must be an app project
```

## In Studio

Open the solution's folder. The Project view shows **Solution · Name** with the projects (the star marks the startup project), **Build solution**, **Run startup** and **Check**, per-project *set as startup* and *remove*, **New project in solution…** (the New Project dialog has "Add to the open solution") and **Add existing project…**. File → **New Solution…** creates a folder with an empty solution; **Open Solution…** opens one. The language service also reads `<solution>/.coyote/libs`, so `use "Core"` is understood after the first build.

Tests: `tests/solutions/` (basic, chain, cycle, missing, badkey) run by `tests/run.sh`.
