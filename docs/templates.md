# Project templates

A **template** is a whole project folder in one file, `<Name>.cytpl` (strict JSON), so a project can be saved, shared and used for new projects.

```json
{ "schemaVersion": 1, "name": "Dashboard Starter", "description": "Window with a sidebar",
  "files": [ { "path": "$projectname$.cyproj", "text": "..." }, { "path": "assets/logo.png", "base64": "..." } ] }
```

* `text` files must be UTF-8; other files are stored as `base64`. Each file is at most 2 MB, a template at most 32 MB / 2000 files.
* Paths are relative, use `/`, no `..`. The template must contain a project file (`$projectname$.cyproj` or `packages.json`).
* **Placeholders**, replaced in file paths and text files when a project is created: `$projectname$` (the new name) and `$namespace$` (the name without anything but letters and digits).
* When a template is made, the old project name is turned back into the placeholders (whole identifiers in text, anywhere in paths; names shorter than 3 characters only in paths). `--no-placeholders` keeps everything as it is.
* Not packed: `bin`, `obj`, `.coyote`, `.git`, `.vs`, `.idea`, `node_modules`, `*.cytpl`.
* Creating a project never overwrites a file (it fails before writing anything).

## cpm

```
cpm -C <project> template export --name "My App" --description "..."   # saves to the user's template folder
cpm -C <project> template export -o MyApp.cytpl [--no-placeholders]    # writes one file to share
cpm template import MyApp.cytpl [--force]       # validates, then copies into the user's folder
cpm template list                               # id <TAB> title <TAB> built-in|user [<TAB> description]
cpm template show "My App" | remove "My App"
cpm -C NewFolder init Shiny --template "My App" # or a path to a .cytpl; built-in ids: console, library, vui
```

The user's folder is `$COYOTE_TEMPLATES`, else `~/coyote/templates`.

## In Studio

* **New Project** shows the built-in templates and yours (export and delete icons on your tiles); the **Import template…** tile reads a `.cytpl`.
* Project view → **Templates**: *Save project as template…* (into your folder), *Export as template file…*, *Import template file…*. The same commands are in the palette (`Template: …`).

## Download manager (0.19.0)
`cpm init MyDownloads --template vui/downloadmanager` (Studio: New Project, Windows App (VUI), Download manager). A queue of `http://` downloads with Standard.Net: add by URL (Enter), pause/resume (Range), cancel, remove, clear finished, two at a time, list saved to `Downloads.Folder` (`appsettings.json`). It uses the window `timer` to step transfers. Test: `tests/net/dm_*`.
