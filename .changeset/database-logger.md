---
'ai-database': minor
---

`setLogger()`, `getLogger()`, `createConsoleLogger()` and `noopLogger` are exported, with the types `Logger` and `LogLevel`. The documentation told you to import them, but the package did not have them.

**Warnings and errors now go to the console by default**, as in `ai-functions` and `ai-workflows`. Nobody saw them before. `info` and `debug` stay silent. To log nothing, call `setLogger(null)`.

Warnings about records without an embedding name the type and the error, and no longer the ID of a record. This also holds for `DatabaseDO`.
