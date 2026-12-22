---
'business-as-code': patch
---

Security fix: `evaluateCondition` no longer passes its input to `eval`. Before this release, anyone who could write a workflow condition could run code in the process that evaluated it. Upgrade if your conditions come from users, models or stored data.

The function now parses a fixed grammar:

- field paths, such as `customer.plan` or `{{customer.plan}}`. They read own properties only, and `__proto__`, `constructor` and `prototype` are rejected
- numbers, quoted strings, `true`, `false`, `null` and `undefined`
- `===`, `!==`, `==`, `!=`, `>`, `>=`, `<` and `<=`
- `&&`, `||`, `!` and parentheses

**Check your workflows before you upgrade: some that never fired may start to.** These conditions were always false before, whatever the data, and now evaluate correctly:

- a condition that starts with a path into an object, such as `customer.plan === "enterprise"`
- a condition that uses braces, such as `{{customer.plan}} == "enterprise"`

A condition is also no longer upset by a context key whose name appears in a string or inside a path.

Compatibility: anything else now throws a `SyntaxError`. Arithmetic, calls and brackets used to run, and a malformed or empty condition used to return `false`. A missing field still makes the condition false. An object is now compared by identity, so it is only equal to itself, and it is never greater or less than another value.

`fillTemplate` also reads own properties only, so `{{user.constructor}}` is now empty.
