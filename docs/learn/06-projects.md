# 6. Projects and packages

A project is a folder with a `.cyproj` file (XML), an entry file and optional `appsettings.json`.

```
cpm init MyApp               # a console app
cpm init MyApp --vision      # a Windows app with Vision UI (src, windows, models, styles)
cpx start                    # build and run
cpm build                    # produce MyApp.exe (native when clang is installed)
```

* Several projects form a **solution** (`.cysln`): see [solutions](../solutions.md).
* Re-usable starting points are **templates**: see [templates](../templates.md).
* The `<Application>` element gives the .exe an icon, assembly name and version information: [projects](../projects.md).

Next: [7. Windows apps with Vision UI](07-vision.md).
