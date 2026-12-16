# Vision UI: windows from XML

Vision UI is Coyote's GUI framework. You describe a window in an **XML file**, write the logic in a **Coyote class**, and Vision turns
the XML into native Windows controls. It is the library `VisionUI` (`use "VisionUI"`).

> **Status.** Windows is the target. Everything except the actual Win32 drawing runs on Linux through a *headless backend* (same code, no screen),
> and that is what the tests use. The Win32 code (all controls, dialogs, Table/Tree/Tabs) compiles but **has not been run on real Windows yet**;
> see [windows-verification.md](windows-verification.md). Android is not available.

**On this page:** [A first project](#a-first-project) · [The window file](#the-window-file) · [Controls](#controls) · [Layout](#layout) ·
[Bindings and events](#bindings-and-events) · [Styles, designs and components](#styles-designs-and-components) · [Dialogs](#dialogs) ·
[Several windows](#several-windows) · [The designer](#the-designer) · [Code reference](#code-reference) · [Limits](#limits)

## A first project

```
mkdir MyApp && cd MyApp
cpm init MyApp --vision        # creates the project in the current folder; needs no network; --vui is the same
coyote run src/main.coy
```

This creates (the folder names are fixed; Vision looks for them):

```
MyApp.cyproj          the project file, "projectType": "windows-app-vui", requires ["VisionUI"]
appsettings.json      settings, read with app.Configuration
src/main.coy          starts the application
windows/              one XML file per window, plus MainWindow.xml.coy (the code of that window)
models/               your own components (reusable pieces of XML, see below)
styles/               style packs: every design pack that is installed, plus your own
```

**src/main.coy**
```
use "Standard"
use "VisionUI"
use "MyApp.Windows"                      # the namespace of the window code (the ns="..." of the XML)

var builder = ApplicationBuilder.Create()
builder.Configuration.Setup("appsettings.json")
var app = builder.Build()

app.Map("~/windows/MainWindow.xml", new MainWindow())    # the first window mapped is the main window
app.Run()
```
`~` is the folder of `appsettings.json`.

**windows/MainWindow.xml**
```xml
<Window ns="MyApp.Windows" name="MainWindow">
    <Meta>
        <Basic title="Main Window" width="480" height="320" />
        <Import src="VisionUI.Designs.Material" type="Style" />
    </Meta>
    <Label text="Clicked $Model.Counter times" />
    <Button text="Click me" onClick="Clicked" />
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
        here.Handle("Clicked", (EventArgs e) : EventResults => here.Clicked(e))
    }
    method Clicked(EventArgs e): EventResults {
        here.Model.Set("Counter", here.Model.GetInt("Counter") + 1)
        return EventResults.Handled
    }
}
```

Two small tables connect XML and code, because Coyote has no reflection: the **Model** (named values: `$Model.Counter` in XML reads `Model.Get("Counter")`,
`Model.Set` redraws the window) and **Handle(name, fn)** (connects `onClick="Clicked"` to a function).
`appsettings.json` is `{ "Targeting": { "Platform": "Windows" }, "Logging": { "Level": "Information" } }`
(levels: Trace, Debug, Information, Warning, Error, None). Your own values: `app.Configuration.Get("A.B", "default")`, `GetInt`, `GetBool`.

## The window file

The root is `<Window ns="Namespace" name="ClassName" [onClosing="Handler"] [onLoad="Handler"] [onResize="Handler"]>`. Its children: one `<Meta>`, then controls.

```xml
<Meta>
    <Basic title="Settings" width="480" height="320" />        <!-- window title and client size (default 480 x 360) -->
    <Import src="VisionUI.Designs.Material" type="Style" />     <!-- a design/style pack -->
    <Import src="MyApp.Models.Components.WarningButton" type="Component" />   <!-- a component of yours -->
</Meta>
```

**Every page imports what it uses.** A style pack or component that is not imported is an error that names the line. `type` is `Style` (a pack from `styles/`
or a built-in design such as `VisionUI.Designs.Material`, `.Ocean`, `.Dark`), `Component`, or `Design` (a built-in design by its full name, `VisionUI.Packages.Designs.Ocean`).
Comments are `<!-- ... -->` only (`#` comments are not XML). Mistakes (unknown element, unclosed tag, unknown `attach` id, non-numeric size) are reported as `file: line N: message`.

## Controls

Every control also accepts the [common attributes](#common-attributes). Events are listed with each control; the handler receives an `EventArgs`.

| Element | What it is | Own attributes | Events |
|---|---|---|---|
| `Label` | text | `text` | `onClick`, `onDoubleClick` |
| `Heading` | a label in a bigger bold font | `text`, `level` (1-3) | |
| `Badge` | a small coloured pill | `text` | |
| `Button` | push button | `text`, `style="secondary"` | `onClick`, `onFocus`, `onBlur` |
| `Link` | clickable text | `text` | `onClick` |
| `TextBox` | one-line edit box | `text`, `multiline`, `password`, `readonly` | `onChange`, `onKeyDown`, `onFocus`, `onBlur` |
| `TextArea` | multi-line edit box | `text`, `rows` (lines shown, default 5), `readonly` | same as TextBox |
| `PasswordBox` | edit box that hides its text | `text` | same as TextBox |
| `NumberBox` | number edit box | `text`, `readonly` | `onChange` |
| `DatePicker` | calendar drop-down, text is `yyyy-MM-dd` | `text` | `onChange` |
| `CheckBox` | check box | `text`, `checked` | `onChange`, `onClick` |
| `RadioButton` | one of a group | `text`, `group`, `checked` | `onChange` |
| `ToggleButton` | on/off switch | `text`, `checked` | `onChange` |
| `Slider` | position | `min`, `max`, `value` | `onChange` |
| `ProgressBar` | progress | `min`, `max`, `value` | |
| `ComboBox` | drop-down list | `items="A,B,C"` or `<Item text="A"/>`, `selected` | `onSelect` |
| `ListBox` | list | `items`, `selected` | `onSelect`, `onDoubleClick` |
| `Table` | rows and columns | `<Column title width/>`, `<Row cells="a,b"/>` or `<Row><Cell>a</Cell>..</Row>`, `selected` | `onSelect`, `onDoubleClick` |
| `Tree` | expandable tree | `<Node text="..."><Node .../></Node>`, `selected` | `onSelect`, `onDoubleClick` |
| `Tabs` | tab pages | `<Tab title="...">controls</Tab>`, `selected` | `onSelect` |
| `Separator` | thin line | | |
| `Spacer` | empty space (weight 1 by default) | `weight`, `width`, `height` | |

Setting `Checked = true` on a radio button in code clears the others of its `group` (0.19.1). A combo box's chosen entry is `SelectedText` (`Text` stays empty); in tests a control on a tab that is not shown cannot be clicked, `Select` the tab first.

Tables and trees have the selected index in `Value`; in code `table.AddRow(array)`, `Clear()`, `Cell(row, col)`, `Count`. A tree's index counts its nodes top to bottom.

### Common attributes

| Attribute | Meaning |
|---|---|
| `id` | name to find the control: `window.Find("id")` |
| `visible`, `enabled` | `true`, `false` or `$Model.Name`; hidden controls take no room |
| `width` | pixels, or `stretch`; `height` pixels; `minWidth`, `maxWidth`, `minHeight`, `maxHeight` |
| `margin`, `padding` | space outside / inside. `8` = all sides, `8,4` = left+right and top+bottom, `1,2,3,4` = left, top, right, bottom |
| `align` | `left`, `center`, `right`, `stretch` (horizontal) |
| `valign` | `top`, `center` (or `middle`), `bottom`, `stretch` |
| `weight` | in a stack: share of the free space (`0` = natural size) |
| `fontSize`, `bold`, `color`, `background` | look. Colours: `#RGB`, `#RRGGBB`, or `accent`, `foreground`, `background`, `muted`, `surface`, `white`, `black` (and `success`, `danger`, `warning`, `info` in packs that define them) |
| `style` | a named style, or several: `style="Material.Primary,Material.Wide"` |
| `tooltip` | text shown when the mouse rests on the control (1.20) |
| `attach="id1,id2"` | the controls arrive in `e.Attached[0]`, `e.Attached[1]`... |

Text can also be the inner text of a button. Numeric entities such as `&#8722;` work.

## Layout

No coordinates. A container places its children; you choose the container.

| Container | How it places children |
|---|---|
| `StackPanel` (`Card`, `Panel`) | in one direction: `orientation="vertical"` (default) or `horizontal`; `spacing` (or `gap`) between children. A child with `weight="1"` takes the free space (shared by weight). `Card` has a surface background and padding. |
| `Toolbar`, `StatusBar` | a horizontal stack with a surface background across the full width |
| `Grid` | `columns="100,*,2*"`, `rows="auto,*"`: a number is pixels, `auto` fits the content, `*`/`2*` share what is left. Children say `row`, `col`, `rowSpan`, `colSpan` (counting from 0). A cell outside the grid is an error. |
| `DockPanel` | each child says `dock="top"`, `bottom`, `left`, `right` or `fill`; children are placed in order and `fill` takes the rest |
| `WrapPanel` | children flow left to right and start a new line when full |
| `Tabs` | one `<Tab>` page is shown at a time |
| `GroupBox` | a framed stack (when it has children) |

Rules worth knowing: in a vertical stack labels, edit boxes and lists stretch across the width, buttons are 140 px (or as wide as their text) unless `width` is given;
in a horizontal stack widths are automatic (label 8 px per character, button 120+, edit box 200). A window with one `Grid`, `DockPanel` or `Tabs` as its only child lets it fill the window.
Resizing lays everything out again. Sizes are device-independent pixels (96 dpi).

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

## Bindings and events

* **Bindings.** In `text`, `visible`, `enabled`, `checked`, `value` and `selected`, `$Model.Name` is replaced by the model value (several per text are allowed). A text box whose text is exactly `$Model.Name`,
  or a check box with `checked="$Model.Flag"`, is **two-way**: the user's input is written back to the model.
* **Handlers.** `onClick="Name"` calls the function registered with `here.Handle("Name", fn)`; alternatively override `OnEvent(string handlerName, EventArgs e)` and `switch` on the name.
  A handler returns `EventResults.Handled`, `Unhandled` or (closing) `Cancel`. A handler that throws is logged (`[error] window X: handler 'Y' failed (click on button 'ok'): ...`) and the program continues; an unknown handler name logs a warning.
* **Window events:** `onLoad`, `onShown` (after the first paint), `onResize`, `onClosing` (return `Cancel` to keep the window open) and `onTimer`. `timer="ms"` on the `Window` (at least 10) calls `onTimer` repeatedly; `Window.Tick(force)` is what the run loop calls.
* **More control events:** `onEnter` / `onEscape` (key 13 / 27 in a control; on the `<Window>` they run when the focused control has no handler of its own, Win32 unverified), `onCheck` / `onUncheck` (check box, toggle, radio).
* **`EventArgs`:** `Source` (the control), `Sender`, `Name` (`click`, `change`, `focus`, `blur`, `dblclick`, `key`, `load`, `resize`, `closing`; a selection in a list, combo box, table, tree or tab is a `change`), `Value` (new text, `"true"`/`"false"`, or the selected entry), `Index` (selected index), `Key` (key code for `key`), `Attached`.

## Data, background work and forms (1.10)

* **BindingList.** `items="$Model.People"` on a `Table`, `ComboBox` or `ListBox` shows a `BindingList` that you keep in the model (`Model.Set("People", list)`). Rows are tab-joined cells:
  `list.Add(["Ada", "36"])`, `AddItem`, `RemoveAt(i)`, `Set(i, cells)`, `SetCell(i, col, text)`, `Clear()`, `Find(text)`, `SortBy(column, descending)`, `NoSort()`, and a per-row `Tag(i)` for your own object.
  After `list.Attach(window)` every change refreshes the window by itself. `filter="$Model.Search"` (and `filterColumn="1"`) show only rows that contain the text; `Control.SelectedRow` is the row of the underlying list, whatever the sorting or filtering.
* **Background jobs.** There are no threads: a `Job` is time-sliced. Subclass it and return `true` from `Step()` when finished (set `Percent`/`Message` as you go); the run loop gives each job a few milliseconds between events,
  so the window stays responsive. `window.Start(job, "OnProgress", "OnDone")` names the two handlers (`EventArgs.Work` is the job, `Index` its percent, `Value` its message); `job.Cancel()`, `Succeeded`, `Error` (an exception in `Step` is caught and stored).
  `window.After(ms, "Handler")` runs a handler once later. `ProcessJob(program, args)` runs a program and fails the job on a non-zero exit code. One long `Step()` still blocks, so keep steps short.
* **Validation.** Attributes on `TextBox`, `TextArea`, `NumberBox`, `ComboBox`: `required="true"`, `minLength`, `maxLength`, `min`/`max` (numbers), `pattern` (`email`, `digits`, `number`, `integer`, `letters`, `alnum`), `error="own message"`,
  `errorTarget="labelId"` (that label shows the message). A control is checked when it loses the focus; `window.Validate()` checks all of them, focuses the first failure and returns `true` when everything is fine;
  `Control.Error`, `Control.Check()` and `window.Errors()` give the messages.
* **Focus.** `tabIndex="1"`, `"2"` ... sets the Tab order (`window.TabOrder()`, `TabNext(from, back)`; the Tab key moves along it when the window has any), `Control.Focus()` works and `window.Focused` is the control that has it.
  A button with `default="true"` is clicked by Enter, one with `cancel="true"` by Escape, wherever the focus is (not in a multi-line text box; an `onEnter`/`onEscape` of the control or window wins). Win32: Tab and key events from the native controls are unverified.
* **Better errors.** `window.MissingHandlers()` lists handler names in the XML that nobody registered; the window logs them as one warning when it is built (unless it overrides `OnEvent` and handles unknown names).
  A handler that throws now logs the event and control: `handler 'Save' failed (click on button 'ok'): ...`.

## Menus, dialogs and desktop controls (1.15)

* **Menu bar.** `<Menu>` directly inside `<Window>` holds `<MenuItem text="&amp;File">` entries (nested `MenuItem`s make sub-menus, `<Separator />` draws a line). An entry has `id`, `text` (`&amp;` marks the access key),
  `shortcut="Ctrl+S"` (Ctrl/Shift/Alt plus a letter, digit, F1-F24, Enter, Delete, Esc, Insert, Home, End, Space, Tab, Backspace, PageUp, PageDown), `onClick`, `check="true"` (a click flips the check mark), `checked`, `enabled`.
  Code: `SetMenuChecked(id, bool)`, `SetMenuEnabled(id, bool)`, `SetMenuText(id, text)`, `IsMenuChecked(id)`, `MenuEntryNamed(id)`. The handler gets `EventArgs` with `Name` = `menu`, `Value` = the id. On Windows the shortcuts are real accelerators; tests call `window.PressShortcut("Ctrl+S")`.
* **Context menus.** `<ContextMenu name="edit">` (same entries, next to `<Menu>`), then `contextMenu="edit"` on any control shows it on right click; `onContext="Handler"` only reports the click (`Value` = "x,y").
  In a menu handler `e.Source` is the control that was clicked. `window.ShowContextMenu(name, x, y)` shows one from code. Tests: `UiHost.SimMenuAnswer(index)` picks the next answer, `control.SimContext()` right-clicks.
* **Modal dialogs.** Map a window like any other (`app.MapText(xml, name, dialog)` or `app.Map(...)`), then `int result = dialog.ShowDialog(owner)`: the owner is disabled while it is open and the call returns `DialogResult` when the dialog closes.
  A button with `dialogResult="1"` closes it with that result (its `onClick` may return `EventResults.Cancel` to keep it open, for example when `Validate()` fails); the close box gives 0; `dialog.CloseWith(n)` from code. Combine with `default="true"` / `cancel="true"`.
* **Tree check boxes.** `<Tree checkboxes="true" onCheck="A" onUncheck="B">`; `tree.IsChecked(i)`, `SetChecked(i, bool)`, `CheckedItems()`; the handler gets `Index` = the node, `Value` = "true"/"false".
* **TimePicker** (`HH:mm`, text like a `DatePicker`). **SplitPanel:** `<SplitPanel orientation="horizontal|vertical" split="30%|240" bar="6" barColor="#c8c8c8">` with exactly two children becomes a grid of pane, bar, pane.
  The bar is **not draggable yet** (a draggable splitter needs mouse handling in the host); change the split by editing the window file.
* Not in 1.15: closable tabs, images and charts (these need owner-drawn or custom-drawn host controls; planned for 1.20).

## Designs, animation, tools and images (1.20)

**Switching the design while the app runs.** `window.SetDesign("Dark")` (also `"Material"`, `"VisionUI.Designs.Light"`, any registered design; an unknown name throws) changes colors, font and accent of the open window. Controls that took a color from the design follow: `color="accent"`, `background="surface"` (roles: `accent foreground background muted surface secondary secondarytext success danger warning info`), secondary buttons, badges, cards, toolbars. Fixed colors (`#RRGGBB`) stay. Spacing and heights of the first design are kept (only colors/fonts switch). `window.DesignName` tells the current one and the choice survives `Reload()`. Cards, toolbars and status bars now always get a panel so that they can change color.

**Animation.** `window.Animate(control, "width" | "height" | "value", from, to, ms, easing, doneHandler)` changes the size of a control, or the value of a progress bar or slider, over `ms` milliseconds (`easing`: `linear easeIn easeOut easeInOut`; `doneHandler` may be `""`). It is a `Job` (see 1.10), so it runs between events and `job.Cancel()` stops it. `new Animation(...).At(t)` gives the value after `t` ms without running anything (used by the tests). Only these three properties can be animated; there is no opacity.

**Tooltips.** `tooltip="text"` on any control. Real Windows tooltips (`tooltips_class32`); in the headless backend `UiHost.ControlTooltip(handle)` reads it back and `Dump()` prints it.

**Image and Chart.** `<Image src="~/logo.png" width="96" height="96" fit="contain|stretch" />` shows a picture file (the Windows backend loads it with GDI+: png, jpg, gif, bmp; `~/` is the folder of `appsettings.json`). `<Chart type="bar|line|area" data="3,5,2,8" color="accent" width="320" height="160" />` draws a small chart: the rasterizer `Chart.Render(kind, values, w, h, background, color, grid)` (whole numbers only) writes a 24-bit BMP file in the temp folder and the chart is an image control that shows it. `data` may be `$Model.Name` and the chart is drawn again when the data, size or design changes. Headless tests check the BMP bytes, not the pixels shown on screen.

**Test recorder.** `window.StartRecording()`, use the window (or drive it with `Click/Type/Select/PressKey`), `window.StopRecording()` returns Coyote code, one line per step: `win.Find("save")!.Click()`, `...!.Type("text")`, `...!.Select(2)`, `...!.PressKey(13)`; controls without an id come out as comments. Check boxes, toggles and radios are recorded as `Click()`. It records what reached the window, so it is a starting point for a test, not a finished test.

**Hot reload.** `window.Reload()` reads the window file again, `window.ReloadText(xml)` takes the text; both return `""` or the error message. The controls are built again (`ui.windowReset` removes the old ones) while the model, the handlers, the size and the chosen design stay; a window file with an error leaves the old window in place. `app.HotReload = true` watches every window file of a real (non-headless) run every 400 ms (`ReloadJob`) and reports errors to the log. State that lives in controls (typed text, selection, scroll position) is lost on a reload; keep it in the model.

## Styles, designs and components

**Designs** set the window colours, font and spacing. Built in: `Default` (system look), `Material`, `Dark`, `Light`, `Ocean`, `Forest`, `Rose`.
**Style packs** (the `styles/` folder) add a design *and* named styles; installed packs: Material, Bootstrap, Fluent, Nord, Solarized, Dracula, Sunset, Midnight (the setup program installs them as components; `cpm init --vision` copies Material and Bootstrap).
A design is chosen when the window is created.

A **style** is a bundle of attributes for one kind of control:
```xml
<Style ns="Material.Label" base="x:Label"><Attribute color="muted"/></Style>
```
`base="x:Label"` means "every Label". Use it with `style="Material.Label"`, or give several (`style="A,B"`, later ones win). `default="true"` on a style applies it to every control of that base automatically.

A **component** is your own reusable control, kept in `models/`:
```xml
<Component ns="MyApp.Models.Components" name="WarningButton">
    <Meta>
        <Basic title="Warning button" />
        <Attributes>
            <Normal allow="text,id,name" deny="width" />   <!-- which attributes the designer offers -->
            <Events allow="*" />
        </Attributes>
    </Meta>
    <Button style="secondary" width="90" />
</Component>
```
Import it (`type="Component"`), then use it as `<WarningButton text="Careful" />`.

## Dialogs

`Dialogs` (in `VisionUI`) belongs to a window; each call returns `""` when the user cancels. Filters look like `"Text (*.txt)|*.txt|All files|*.*"`.

```
string path = Dialogs.OpenFile(here, "Open a file", "Text (*.txt)|*.txt|All files|*.*", "")
string save = Dialogs.SaveFile(here, "Save as", "Text (*.txt)|*.txt", "", "notes.txt")
string dir  = Dialogs.BrowseFolder(here, "Choose a folder")
if (Dialogs.Confirm(here, "Delete it?", "Delete")) { ... }            # Yes / No
Dialogs.Info(here, "Saved.", "Notes")
int answer = Dialogs.Message(here, "Keep changes?", "Notes", 3, 32)    # buttons 0 OK, 1 OK/Cancel, 3 Yes/No/Cancel, 4 Yes/No; icon 16 error, 32 question, 48 warning, 64 info
```
Results: `Dialogs.Ok`, `Cancel`, `Yes`, `No`. In tests (headless) the answers come from `Dialogs.Answer("...")`, in order.

**Pop-ups (0.19.0)** are small Vision windows that run their own loop until closed (the owner is not disabled):
```
string name = Dialogs.Prompt(here, "Your name?", "Welcome", "")      # text input, "" when cancelled
int r = Dialogs.Ask(here, "Save?", "Notes")                           # Yes / No / Cancel
Dialogs.Error(here, "Disk full.", "Notes"); Dialogs.Warning(here, "Careful.", "Notes")
Dialogs.Toast(here, "Saved", 1500)                                     # closes itself after the milliseconds
var pd = Dialogs.Progress(here, "Copying", "Starting", 100); pd.Update(40, "Half"); pd.Close()
```
Headless: Prompt/Ask take answers from `Dialogs.Answer`; Toast and Progress do not open. `Application` got `Pump()`, `RunUntilClosed(window)` and `Unmap(window)` for this. Win32 behaviour is unverified.

## Several windows

Map every window in `main.coy` (`app.Map(path, new SettingsWindow())`); the first is the main window, the others are opened by name with `app.Open("SettingsWindow")`
(call `app.Prepare()` first if you open from outside `Run`). The template `multiwindow` shows it (`cpm init MyApp --template vui/multiwindow`, or Studio: New Project, Windows App (VUI)).

## The designer

In Coyote Studio, open a `windows/*.xml` file and press `Ctrl+Shift+V` (or the *Designer* button). **The designer is only a wizard for the XML file**: it reads and writes exactly the file described above, so
everything it does you can do by hand, and everything you type by hand it understands. You can drag controls from the toolbox onto the window (or into containers), move them, edit properties in the property grid
(grouped: Basic, Layout, Style, Events; the grid offers `row`/`col` inside a Grid, `dock` inside a DockPanel, `weight` inside stacks), pick a design or style pack, and add your components.
It previews the window with the chosen design; it does not preview the styles of a pack yet.

## Code reference

* `ApplicationBuilder.Create()`, `.Configuration` (`Setup(path)`, `SetupText(json)`, `Get/GetInt/GetBool`, `BaseDirectory`), `.Build()`.
* `Application`: `Map(path, window)`, `MapText(xml, sourceName, window)`, `Prepare()`, `Run()` (event loop, returns 0), `Open(name)`, `WindowNamed(name)`, `Dispatch(event)`, `Log`, `Configuration`, `Styles`.
* `Window`: `Model`, `Find(id)`, `Handle(name, fn)`, `OnEvent`, `OnClosing(e)`, `Close()`, `Refresh()`, `Title`, `Width`, `Height`, `Dump()` (a text picture of the window, used by tests).
* `Control`: `Id`, `Kind`, `Text`, `Visible`, `Enabled`, `Checked`, `Value`, `SelectedText`, `Count`, `SetItems`, `AddRow`, `Clear`, `Cell`, `Focus()`, `Select(i)`, and for tests `Click()`, `Type(text)`, `DoubleClick()`, `PressKey(code)`.
* The `ui` host module is the thin layer under the library (`UiHost`); use `VisionUI`, not the host directly. Permission `ui` is granted by `coyote run` and Studio.
  The Win32 backend runs real windows; the headless backend (every other system, or `COYOTE_UI=headless`) ends `app.Run()` by itself when no event is pending.
  Since 0.20.0 `coyote-llvm` builds Vision programs as real native code: the same `host_ui.cpp` is compiled into the program (needs clang++, see [llvm](llvm.md)).

## Limits

Not available: scroll views, closable tabs, a draggable splitter, per-monitor DPI, real threads (jobs are time-sliced; a long handler or `Step` freezes the window), Android, reflection-style binding (`here.Counter`),
checking handler names at compile time (they are checked when the window is built), a pack-style preview in the designer, generic methods in classes (language limit). Win32 behaviour has not been verified on Windows.
