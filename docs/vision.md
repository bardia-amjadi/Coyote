# Vision UI (0.12.0, Gen One preview)

Vision is Coyote's GUI framework: windows are described in XML, the code behind them is a Coyote class, and the controls
are **native Windows controls** (Win32 STATIC / BUTTON / EDIT). It is the library `VisionUI` (`use "VisionUI"`), an
**optional component**: the installer offers it separately, `libs/visionui.lib` is all it needs.

Status: **Windows only** (Android comes later). Everything except the Win32 drawing was run on Linux through a headless backend
(the same code path, no screen). The Win32 backend compiles warning-free with MinGW and links into `pvm.exe`, but it has
**never been run on real Windows**: `selftest\run-selftest.bat` has a Vision step for that (see `docs/windows-verification.md`).

## A project

`cpm init MyApp --vision` creates it (needs no network; run `cpx`/`coyote` from the project folder):

```
MyApp.cyproj            requires ["VisionUI"]
appsettings.json
src/main.coy
windows/MainWindow.xml
windows/MainWindow.xml.coy
```

(The project file is `.cyproj` like every Coyote project.)

**src/main.coy**
```
use "Standard"
use "VisionUI"
use "MyApp.Windows"           # the namespace of MainWindow.xml.coy (= ns="..." in the XML)

var builder = ApplicationBuilder.Create()
builder.Configuration.Setup("appsettings.json")
var app = builder.Build()

app.Map("~/windows/MainWindow.xml", new MainWindow())   # the first mapped window is the main window

app.Run()
```
`~` is the folder of `appsettings.json` (the working directory when no settings file was loaded). Run from the project folder:
`coyote run src/main.coy`.

**appsettings.json** - JSON, read by the small forgiving reader in VisionUI (comments, a missing comma and trailing commas are accepted):
```
{ "Targeting": { "Platform": "Windows" }, "Logging": { "Level": "Information" } }
```
`Targeting.Platform` must be `Windows` (anything else is an error for now). `Logging.Level`: Trace, Debug, Information, Warning, Error, None
(`app.Log.Info(...)` etc. print `[info] ...`). Read your own values with `app.Configuration.Get("A.B", "default")`, `GetInt`, `GetBool`.

**windows/MainWindow.xml**
```
<Window ns="MyApp.Windows" name="MainWindow">
    <Meta>
        <Basic title="Main Window" width="480" height="320" />
        <Import src="VisionUI.Packages.Designs.Material" />
    </Meta>
    <Label text="Hello World" />
    <Label id="counterLabel" text="You clicked $Model.Counter times" visible="false" />
    <Button text="Click Me" onClick="ButtonClicked" attach="counterLabel" />
</Window>
```

**windows/MainWindow.xml.coy**
```
namespace MyApp.Windows
use "Standard"
use "VisionUI"

public class MainWindow : Window {
    constructor() {
        here.Model.Set("Counter", 0)
        here.Handle("ButtonClicked", (EventArgs e) : EventResults => here.ButtonClicked(e))
    }
    method ButtonClicked(EventArgs e): EventResults {
        int n = here.Model.GetInt("Counter") + 1
        here.Model.Set("Counter", n)
        e.Attached[0].Visible = true
        return EventResults.Handled
    }
}
```

### Why it differs from the first sketch
The sketch used `here.Counter++` on a property and `onClick` as a method name. Coyote has no reflection (the language is frozen), so the XML
cannot look up a property or a method by name. Vision therefore uses two small, explicit tables instead:
* **`Model`** (`ViewModel`): named values. `$Model.Counter` in the XML reads `Model.Get("Counter")`; `Model.Set` refreshes the window.
* **`Handle(name, fn)`**: connects the name in `onClick="ButtonClicked"` to code. Alternative: override `OnEvent(string handlerName, EventArgs e)` and `switch` on the name.

Reflection-based binding (`here.Counter` directly) is a possible Gen One language addition; it needs your decision because the language is frozen.

## Windows App (VUI): the project type (0.12.0)

`"projectType": "windows-app-vui"` in the `.cyproj` (values: `console-app`, `library`, `windows-app-vui`). It is what
**New Project > Windows App (VUI)** in Coyote Studio and `cpm init Name --vision` (alias `--vui`) create. The default is a
**Hello World with a counter**: an accent banner, a big `$Model.Counter`, a message line and three buttons (`-`, `Count up`, `Reset`).
`MainWindow.xml.coy` is the child of `MainWindow.xml`: Studio shows it nested under the XML in the project tree (click the arrow),
and the VS Code extension turns on `explorer.fileNesting` for `*.xml` -> `${capture}.xml.coy`.

## Styling attributes (0.12.0)

On any control: `fontSize` (points), `bold`, `color`, `background`, `margin`, `align` (`left|center|right|stretch`), `valign` (`middle`).
Colors: `#RGB`, `#RRGGBB` or `accent`, `foreground`, `background`, `muted`, `surface`, `white`, `black`. Buttons: `style="secondary"`
(soft tinted button; `primary` is the default look) with rounded corners. `&#8722;` / `&#x2212;` numeric entities work in the XML.
`Dump()` prints `style=size,bold,color,background,align,valign` for styled controls.

## The XML
Root `<Window ns="..." name="...">`. Children: `<Meta>` then controls.

| Element | What | Attributes |
|---|---|---|
| `<Meta><Basic title width height />` | window title and client size (default 480 x 360) | |
| `<Meta><Import src="..." />` | design: `VisionUI.Packages.Designs.Default` (system look), `.Material`, `.Dark` | |
| `<Label>` | text | `text` |
| `<Button>` | push button | `text`, `onClick` |
| `<TextBox>` | one-line edit box | `text`, `onChange` |
| `<CheckBox>` | check box | `text`, `checked`, `onChange`, `onClick` |
| `<StackPanel orientation="vertical\|horizontal" spacing="8">` | layout container, may nest | |

Common attributes: `id` (find it with `window.Find("id")`), `visible`, `enabled`, `width` (pixels or `stretch`), `height`, `attach="id1,id2"`
(the controls arrive in `e.Attached[0]`, `e.Attached[1]` ...). The text of a `<Button>x</Button>` element can also be its inner text.
Unknown elements, unclosed tags, unknown `attach` ids and non-numeric sizes are errors with `file: line N: message`.

### Bindings
In `text`, `visible`, `enabled` and `checked`, `$Model.Name` is replaced by `Model.GetString("Name")` (several per text are allowed). A **text box whose
text is exactly `$Model.Name`** is two-way: typing writes the model; a **check box with `checked="$Model.Flag"`** likewise. `visible="$Model.Show"` accepts a boolean or `"true"`.

### Layout
No coordinates: controls are placed top to bottom with the design's padding and spacing. Labels, text boxes and check boxes stretch across the
window; buttons are 140 px wide (or as wide as their text) unless `width` says otherwise; hidden controls take no room. A horizontal `StackPanel`
uses automatic widths (label: 8 px per character, button 120+, text box 200). Resizing the window lays it out again. All sizes are device-independent pixels (96 dpi); the Win32 backend scales them.

### Designs
`Default`: the system look. `Material` (light gray-white, purple accent, Segoe UI 10) and `Dark`: window background, text colour and font are set,
and **buttons are drawn flat in the accent colour** (owner-drawn, white text, darker while pressed). Labels and check boxes follow the colours; the edit box stays white.
A design is chosen when the window is created; changing it later is not supported.

## API
* `ApplicationBuilder.Create()`, `.Configuration` (`Setup(path)`, `SetupText(json)`, `Get/GetInt/GetBool`, `BaseDirectory`), `.Build()`.
* `Application`: `Map(path, window)`, `MapText(xml, sourceName, window)`, `Prepare()` (create + show the main window), `Run()` (event loop; returns 0), `Open(name)`, `WindowNamed(name)`, `Dispatch(event)`, `Log`, `Configuration`.
* `Window`: `Model`, `Find(id)`, `Handle(name, fn)`, `OnEvent`, `OnClosing(e)` (return `EventResults.Cancel` to keep the window), `Close()`, `Refresh()`, `Title`, `Width`, `Height`, `Dump()`.
  `onClosing="Name"` on the `<Window>` element names a handler for closing.
* `Control`: `Id`, `Kind`, `Text`, `Visible`, `Enabled`, `Checked` (properties), `Click()`, `Type(text)` (simulate the user).
* `EventArgs`: `Source`, `Sender`, `Name` (`click`, `change`, `closing`), `Value` (new text / "true"/"false"), `Attached`, `Find(id)`. `EventResults`: `Handled`, `Unhandled`, `Cancel`.
* A handler that throws is logged (`[error] window X: handler 'Y' failed: ...`) and the program continues; an unknown handler name logs a warning.

## The `ui` host module
Permission `ui` (granted by `coyote run`, Studio and `pvm --allow-all`). Use it through `UiHost` (VisionUI) only; it is the thin layer under the library:
`windowCreate/Show/Close/SetTitle/SetTheme/ClientSize`, `controlCreate/SetText/GetText/SetVisible/GetVisible/SetEnabled/GetEnabled/SetChecked/GetChecked/SetBounds/Bounds`,
`nextEvent(waitMs)`, `simClick/simSetText/simClose`, `backend()`.
Events are TAB-separated strings: `click<TAB>ctl`, `change<TAB>ctl`, `close<TAB>win`, `resize<TAB>win<TAB>w<TAB>h`, `quit`.

* **Win32 backend** (Windows): real top-level windows; `nextEvent` pumps messages (tab navigation works; DPI aware, sizes scaled; the exe manifest gives modern control styling).
  `WM_CLOSE` becomes a `close` event and the program decides (`Window.Close`). `nextEvent` returns `quit` when the last window is gone.
* **Headless backend** (every other system, or Windows with `COYOTE_UI=headless`): the same model without a screen; `nextEvent` returns `quit` as soon as no event is pending,
  so `app.Run()` ends by itself. This is what the regression tests use (`tests/cases/vision_*.coy`).
* The `ui` hosts are **not native yet**: `coyote-llvm` builds Vision programs as a bundled-PVM executable (with the usual note).

## 0.16.0: more controls, events, designs

**Controls** (XML element names): `ProgressBar`, `Slider`, `ComboBox`, `ListBox`, `RadioButton`, `Separator`, `Card`, and `TextBox` with `multiline` / `password`. `StackPanel` takes `padding`; `Card` and a stack with a `background` draw a panel.
**Events**: `onFocus`, `onBlur`, `onDoubleClick`, `onKeyDown`, `onSelect` on controls; `onLoad` and `onResize` on the window.
**Designs**: `Light`, `Ocean`, `Forest`, `Rose` besides the earlier ones (`design="Ocean"` on the window).
**Resize fix**: windows now repaint their controls on resize and maximize (class styles CS_HREDRAW/CS_VREDRAW, clipped children, explicit invalidation). This is Windows-only code and has not been run on Windows.
**Designer**: grouped toolbox, typed property editors, design picker. Tests: `tests/cases/vision_controls.coy`.

## 0.18.0: layout system and more controls

The designer is only a wizard for the XML file: everything it does can be typed by hand.

**Common attributes (every control):** `margin` and `padding` take `8` (all sides), `8,4` (left+right, top+bottom) or `left,top,right,bottom`; `minWidth`, `maxWidth`, `minHeight`, `maxHeight`; `valign` (`top`, `center`, `bottom`, `stretch`); `align` (`left`, `center`, `right`, `stretch`); `weight` (see StackPanel); `gap` (same as `spacing`).

**Layout containers**

| Element | What it does |
|---|---|
| `StackPanel` / `Card` / `Panel` | one direction (`orientation`), `spacing`/`gap`. A child with `weight="1"` takes the space that is left over (shared by weight). |
| `Toolbar`, `StatusBar` | horizontal stack with a surface background, stretched to the full width. |
| `Grid` | `columns="100,*,2*"` and `rows="auto,*"`: a number is pixels, `auto` fits the content, `*` / `2*` share what is left. Children say `row`, `col`, `rowSpan`, `colSpan`. A cell outside the grid is an error that names the line. |
| `DockPanel` | children say `dock="top\|bottom\|left\|right\|fill"`; they are placed in order, the last `fill` takes the rest. |
| `WrapPanel` | children flow left to right and wrap. |
| `Tabs` | `<Tabs><Tab title="General">...</Tab></Tabs>`; `selected` is the open tab, `onSelect` fires when it changes. |
| `GroupBox` | with children it is a framed stack. |
| `Spacer` | empty space; `weight` defaults to 1, so it pushes the controls after it to the end of a row. |

A window with one `Grid`, `DockPanel` or `Tabs` as its only child lets it fill the whole window.

**New controls:** `TextArea` (`rows`), `Table` (`<Column title width/>`, `<Row cells="a,b"/>` or `<Row><Cell>..</Cell></Row>`; code: `AddRow`, `Clear`, `Cell(r, c)`, `Count`, `Value` = selected row, events `onSelect`/`onDoubleClick`), `Tree` (`<Node text="..."><Node .../></Node>`; `Value` = index in the flattened list), `Heading` (`level` 1-3), `Badge`, `PasswordBox`.

```xml
<DockPanel gap="6">
    <Toolbar dock="top"><Button text="New" width="70" /><Spacer /><Button text="Save" width="70" /></Toolbar>
    <StatusBar dock="bottom"><Label text="Ready" /></StatusBar>
    <Grid dock="fill" columns="80,*" rows="auto,*" gap="8">
        <Label text="Name" row="0" col="0" /><TextBox id="name" row="0" col="1" />
        <Table id="people" row="1" col="0" colSpan="2" onSelect="Picked">
            <Column title="Name" width="200" /><Column title="Age" width="60" />
            <Row cells="Ada,36" />
        </Table>
    </Grid>
</DockPanel>
```

**Not there yet:** scroll views, menus, tooltips, images, and a tree with collapsible state in code. The Win32 versions of Table/Tree/Tabs were not run on Windows.

## 0.17.0: dialogs, controls, styles, components, folders, multi-window

**Dialogs** (`VisionUI.Dialogs`): `Dialogs.OpenFile(title, filter)`, `Dialogs.SaveFile(...)`, `Dialogs.Folder(title)`, `Dialogs.Message(title, text)`; they return the chosen path or an empty string. On Windows they are the native Win32 dialogs; the headless backend answers from a script (used by the tests).

**New controls:** `GroupBox`, `Link`, `Toggle`, `Number`, `DatePicker` (plus the controls of 0.16.0). All are in the designer palette and can be dragged onto a window.

**Folder structure of a Vision project:** `src/` (code), `windows/` (one XML file per window), `models/` (components), `styles/` (every installed style pack plus your own). `cpm init --vision` writes it.

**Imports:** every page imports what it uses: `<Import src="VisionUI.Designs.Material" type="Style">` and `<Import src="MyApp.Models.Components.WarningButton" type="Component">`. A style or component that is not imported is an error.

**Styles:** `<Style ns="Material.Label" base="x:Label"><Attribute color="muted"/></Style>`; use `style="A,B"` on a control. `default="true"` styles apply to every control of the base type. The packs (Material, Bootstrap, Fluent, Flat, ...) are generated by `tools/make_style_packs.py` into `vision/styles/` and installed as components.

**Components:** `<Component ns="MyApp.Models.Components" name="WarningButton"><Meta><Basic title="..."/><Attributes><Normal allow="text,id,name" deny="width"/><Events allow="*"/></Attributes></Meta><Button style="secondary" width="90"/></Component>`. `allow`/`deny` decide what the designer property grid offers; `*` means all.

**Multi-window apps:** open a second window from code (template `templates/vui/multiwindow`). **Designer:** drag from the palette, a property grid grouped by kind (Basic, Layout, Style, Events), and a component/pack browser. The canvas does not yet preview pack styles.

**Limit:** `#` comments are not supported in the XML; use `<!-- -->`.

## Not there yet (Gen One, in this order of likelihood)
Android; timers/`async` work from UI code (one thread, so a long handler freezes the window); more controls (list, combo box, image, menu, tabs, grid layout); dialogs from XML;
reflection-style binding; styles in files; compile-time check of handler names; Studio designer and templates in the Studio "New project" dialog; the new Visual-Studio-style installer
(this version only adds a plain "Vision UI" component to the existing installer).
