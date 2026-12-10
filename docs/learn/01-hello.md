# 1. Hello, Coyote

Every Coyote program is a text file ending in `.coy`. The first line you almost always write is `use "Standard"`, which
brings in the standard libraries. Then you write statements: they run from top to bottom.

```coy
use "Standard"

Shell.PrintLine("Hello, Coyote!")
```

Run it with `coyote run hello.coy` (or press **Run** in Coyote Studio).

## Values and variables

```coy
use "Standard"

var name = "Ada"          # the type (string) is worked out for you
int age = 36              # or write the type
double height = 1.68
boolean admin = true

Shell.PrintLine(name + " is " + age + " years old and " + height + " m tall")
Shell.PrintLine("admin: " + admin)
```

* `#` starts a comment.
* `+` joins text with numbers and booleans.
* Types: `int`, `long`, `byte`, `double`, `boolean`, `char`, `string`, plus arrays, maps and your own classes.

Next: [2. Decisions, loops and methods](02-flow.md).
