---
'ai-database': minor
---

`hasSchemaChanged()` returns a SHA-256 as `currentHash` when the schema changed or no version is stored. Pass it to `setSchemaVersion()`: with the 32 bits of `computeSchemaHash()`, a changed schema can look the same, such as after `xaf` is renamed to `xbE`. A database that has the short hash stored sees no change, and gets the long one with its next version. `computeSchemaHash()` returns what it did.
