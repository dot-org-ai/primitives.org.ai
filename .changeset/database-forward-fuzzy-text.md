---
'ai-database': minor
---

**Behavior change:** with a provider that has no semantic search, a `~>` reference now links an existing record if its `name`, `title` or `label` is equal to the hint. If its type declares none of these as text, any text field that it declares counts. Case and space around the text do not matter. It always created a record.

It still creates one if nothing is equal, or if there is no hint. So a hint with an email address or a code does not find a record of a type that has a name: look it up and pass its id. Thresholds do not apply. To get a new record every time, use `->`.

Each hint now costs at least one `search()` per type, which scans the type. With the RDB adapter, one `create()` reads each type once for all its hints.
