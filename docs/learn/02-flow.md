# 2. Decisions, loops and methods

```coy
use "Standard"

method Grade(int score) : string {
    if (score >= 90) { return "A" }
    if (score >= 75) { return "B" }
    return "C"
}

int i = 1
while (i <= 3) {
    Shell.PrintLine("round " + i)
    i = i + 1
}

array<int> scores = [95, 80, 40]
in (var s of scores) {
    Shell.PrintLine(s + " -> " + Grade(s))
}

switch (Grade(80)) {
    case "A": Shell.PrintLine("top")
    case "B": Shell.PrintLine("good")
    default: Shell.PrintLine("keep going")
}
```

* `method Name(type arg) : returnType { ... }` declares a method. Without `: type` it returns nothing.
* `while` repeats while the condition is true. `in (var x of items)` visits every item.
* `if` conditions are always in parentheses and bodies always in braces.

Next: [3. Arrays, maps, Lists and generics](03-collections.md).
