# 7. Windows apps with Vision UI

Vision UI builds real Windows windows from XML. A project made with `cpm init --vision` looks like this:

```
MyApp/
  MyApp.cyproj
  appsettings.json
  src/main.coy            starts the app and maps the windows
  windows/                MainWindow.xml + MainWindow.xml.coy (the code behind)
  models/                 your own components
  styles/                 design packs: Material.xml, Bootstrap.xml, ... (more come from the installer)
```

## A window

```xml
<Window ns="MyApp.Windows" name="MainWindow">
    <Meta>
        <Basic title="Counter" width="420" height="260" />
        <Import src="VisionUI.Designs.Material" type="Style" />
    </Meta>
    <Label text="Hello, $Model.Name" style="Material.Heading" />
    <Button text="Settings" onClick="OpenSettings" />
</Window>
```

`$Model.Name` is a binding to the window's model. `onClick="OpenSettings"` names a handler you register in the code behind
with `here.Handle("OpenSettings", ...)`. Open a second window with `app.Open("SettingsWindow")`.

## Styles and components

A **style pack** (`styles/*.xml`) holds a design (colors, fonts, spacing) and named styles. Import it in `<Meta>` and use a style with `style="Pack.Name"`:

```xml
<Style ns="Material.Label" base="x:Label">
    <Attribute color="muted"/>
</Style>
```

A **component** (`models/...xml`) is a control made from other controls, with rules for what a user of it may set:

```xml
<Component ns="MyApp.Models.Components" name="WarningButton">
    <Meta>
        <Basic title="Warning Button" />
        <Attributes>
            <Normal allow="text,id,name" deny="width" />
            <Events allow="*" />
        </Attributes>
    </Meta>
    <Button style="secondary" width="90" />
</Component>
```

```xml
<Import src="MyApp.Models.Components.WarningButton" type="Component" />
...
<WarningButton text="Careful" onClick="Go" />
```

Dialogs (`Dialogs.OpenFile`, `SaveFile`, `BrowseFolder`, `Confirm`) and all controls are described in the [Vision UI reference](../vision.md).
Use the designer in Coyote Studio to drag controls, components and design packs onto a window.
