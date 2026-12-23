---
'ai-database': minor
---

A `~>` relation whose Edge id is longer than 512 characters keeps the Edge that an earlier version stored under that id, for example if you delete a record and create it again. It got a second Edge. This costs one more `get()`, and only for such a long id.
