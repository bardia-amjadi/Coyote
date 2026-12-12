# Coyote documentation: start here

Coyote is a small programming language with its own compiler, virtual machine, package manager, GUI framework (Vision UI) and editor (Coyote Studio).
This page tells you which document to open. Words you do not know are in the [glossary](glossary.md).

## I am new and want to learn Coyote

Read the seven lessons in order (about 10 minutes each). Every code block that is a whole program was run by the test suite.

1. [Hello, Coyote](learn/01-hello.md): install, run, print
2. [Decisions, loops and methods](learn/02-flow.md)
3. [Arrays, maps, Lists and generics](learn/03-collections.md)
4. [Classes](learn/04-classes.md)
5. [Errors, files, JSON and XML](learn/05-data.md)
6. [Projects and packages](learn/06-projects.md)
7. [Windows apps with Vision UI](learn/07-vision.md)

## I want to look something up

| Topic | Document |
|---|---|
| Every part of the language | [language.md](language.md) (formal grammar: [grammar.md](grammar.md)) |
| `use`, `.lib`, Standard, Community, JSON, XML | [libraries.md](libraries.md) |
| Windows GUI apps: controls, layout, styles, dialogs | [vision.md](vision.md) |
| The project file, folders, application icon and version | [projects.md](projects.md) |
| Dependencies, `cpm init`, stamp, solutions, templates | [cpm.md](cpm.md), [solutions.md](solutions.md), [templates.md](templates.md) |
| Running workflows | [cpx.md](cpx.md) |
| Checking and formatting code | [cdt.md](cdt.md) |
| Compiler options | [compiler.md](compiler.md) |
| Debugging | [debugging.md](debugging.md) |
| The editor and designer | [studio-next.md](studio-next.md) |
| Installing Coyote | [installer.md](installer.md) |

## I work on Coyote itself (human or AI)

| Topic | Document |
|---|---|
| **Rules, repository map, build and test commands, how to add a feature** | [../AGENTS.md](../AGENTS.md) |
| State of the project, what is verified, what is open | [HANDOFF.md](HANDOFF.md) |
| How the pieces fit | [architecture.md](architecture.md) |
| Tests and how to add one | [testing.md](testing.md) |
| ML (the intermediate language) | [ml-spec.md](ml-spec.md) |
| Native backend | [llvm.md](llvm.md) |
| Windows verification checklist | [windows-verification.md](windows-verification.md) |
| Plans and decisions | [roadmap-to-1.0.md](roadmap-to-1.0.md), [alpha-1.0-musts.md](alpha-1.0-musts.md), [compatibility.md](compatibility.md) |

## Conventions in these documents

* A line starting with `$` is typed in a terminal; other code blocks are Coyote source or XML.
* "Verified" means it was run on Linux in this repository's tests. "Unverified" means it is written and compiles but has not been run on the target (usually Windows).
* Version numbers in parentheses (for example *0.6.3*) say when something appeared; the language is described as it is today.
