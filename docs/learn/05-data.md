# 5. Errors, files, JSON and XML

```coy
use "Standard"

try {
    array<int> nums = [1]
    int broken = nums[5]
} catch (e) {
    Shell.PrintLine("caught")
}
```

Use `throw "message"` to raise an error and `try { } catch (e) { e.Message } finally { }` to handle it.

## JSON (`Standard.Text.Json`)

```coy
use "Standard"
use "Standard.Text.Json"

var cfg = Json.Parse("{ \"name\": \"Coyote\", \"port\": 8080, \"tags\": [\"a\", \"b\"] }", "config")
Shell.PrintLine(cfg.GetString("name", "?") + " on port " + cfg.GetInt("port", 0))
Shell.PrintLine("second tag: " + cfg.Path("tags.1")!.AsString(""))

var o = Json.Object()
o.Set("ok", Json.Bool(true))
o.Set("count", Json.Int(3))
Shell.PrintLine(o.ToText(0))
```

`Json.Parse` forgives comments and trailing commas (handy for settings files); `Json.ParseStrict` does not.

## XML (`Standard.Text.Xml`)

```coy
use "Standard"
use "Standard.Text.Xml"

var x = Xml.Parse("<app name=\"Demo\"><window id=\"main\" /></app>", "app.xml")
Shell.PrintLine(x.Attr("name", "") + " has " + x.ChildrenNamed("window").length + " window")

var root = Xml.Create("project")
root.AddChild("item").Set("id", "1")
Shell.PrintLine(root.ToText(0))
```

## Files

`File.ReadAllText(path)`, `File.WriteAllText(path, text)`, `Directory.Exists(path)` and friends live in `Standard.IO`.

Next: [6. Projects and packages](06-projects.md).
