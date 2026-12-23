---
'digital-tools': minor
---

`toMCP()` keeps `$schema`, and the names in `required` that are not in `properties`. If the input of `defineTool()` is no object with properties, its `$defs` and `definitions` are now at the top, where its references point, unless it has an `$id` of its own. `toolInputSchema()` leaves out a `const` at the top, because some providers refuse it.
