---
'digital-objects': minor
'ai-workflows': minor
'digital-tasks': minor
---

Hosts change nothing: no bindings, migrations or variables.

**A Durable Object without SQLite now refuses what is too large before it answers.** This concerns
classes that were created with `new_classes`, where a value has at most 128 KiB and a key 2 KiB. Such
an object does not check a write within a transaction. The call succeeded, and storing it failed
afterwards. State machines, tasks and everything else that uses `putAll()` now throw `The stored entry
"…" would be too large, so nothing was changed`.

In such an object, each write of a state machine, and each call of `putAll()`, costs
one more delete operation. In one with SQLite it costs nothing. The check uses the key `"\u007f"`, one
control character. Do not store anything under that key.

If you call `putEntries()` yourself, pass the storage as the third argument to get this check.
