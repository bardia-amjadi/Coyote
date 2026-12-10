# 3. Arrays, maps, Lists and generics

```coy
use "Standard"

array<string> names = ["Ann", "Bo"]
names.push("Cy")
Shell.PrintLine("names: " + names.length + ", first " + names[0])

map<string, int> ages = new map<string, int>()
ages["Ann"] = 31
ages["Bo"] = 25
Shell.PrintLine("Ann is " + ages["Ann"] + ", has Zed: " + ages.containsKey("Zed"))
```

## List<T> and Dictionary<K, V>

`List<T>` grows, searches and sorts. `Dictionary<K, V>` is a safer map. The thing in angle brackets is a *type argument*:
`List<int>` and `List<string>` are two different, fully type-checked classes.

```coy
use "Standard"

var xs = new List<int>()
xs.Add(5)
xs.Add(3)
xs.Add(8)
xs.Sort((int a, int b) : int => a - b)
Shell.PrintLine("sorted first " + xs.First() + ", last " + xs.Last())
var big = xs.Where((int v) : boolean => v > 4)
Shell.PrintLine("bigger than 4: " + big.Count)

var stock = new Dictionary<string, int>()
stock.Set("apples", 4)
Shell.PrintLine("pears: " + stock.GetOr("pears", 0))
```

## Your own generic class

```coy
use "Standard"

class Box<T> {
    field T value
    constructor(T v) { value = v }
    method Get() : T { return value }
}

var b = new Box<string>("hello")
Shell.PrintLine(b.Get())
```

See the [language reference](../language.md#generics) for generic methods and what is not supported yet.

Next: [4. Classes](04-classes.md).
