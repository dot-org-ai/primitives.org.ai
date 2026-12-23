---
'ai-functions': patch
---

`DigitalObjectsFunctionRegistry` finds a function again after a restart when `set(name, fn)` got another name than the definition has. It stored only the name of the definition, so the function was missing under its own name, and each `setAsync()` added one more record. The record now has the name that `set()` got, and `definitionName` if that of the definition is another one.

A function that an older version stored this way is still found, under the name of its definition. Store it again under its name, and delete the old one if you do not need it.
