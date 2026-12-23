---
'ai-database': minor
---

`setLogger()`, `getLogger()`, `createConsoleLogger()` and `noopLogger` are exported, with the types `Logger` and `LogLevel`. The documentation told you to import them, but the package did not have them.

**Warnings and errors now go to the console by default**, as in `ai-functions` and `ai-workflows`. Nobody saw them before. `info` and `debug` stay silent. To log nothing, call `setLogger(null)`. It now also silences a failed event handler, failed embeddings settings, a subscription that the worker refuses and a handler that is dropped, which went to the console directly.

**An error is printed with its message.** Some providers repeat your input in it, such as the text to embed, and then that text is in the console. If the errors of your provider can contain data, set a logger of your own that leaves out the message.

The warning that a provider does not support embeddings settings appears once per process, not for each `DB()`.

Warnings about records without an embedding name the type and the error, and no longer the ID of a record. This also holds for `DatabaseDO`.
