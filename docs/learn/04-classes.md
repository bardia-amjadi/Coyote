# 4. Classes

```coy
use "Standard"

class Animal {
    field string name
    constructor(string n) { name = n }
    method Speak() : string { return name + " makes a sound" }
}

class Dog : Animal {
    constructor(string n) : base(n) { }
    override method Speak() : string { return name + " says woof" }
}

array<Animal> pets = [new Animal("Generic"), new Dog("Rex")]
in (var p of pets) {
    Shell.PrintLine(p.Speak())
}
```

* `field` declares data, `constructor` builds an object, `method` adds behaviour.
* `class Dog : Animal` inherits; `: base(n)` calls the base constructor, and `override method` replaces the inherited method.
* More: interfaces, `property`, `shared` (static) members, enums and `switch` in the [language reference](../language.md).

Next: [5. Errors, files, JSON and XML](05-data.md).
