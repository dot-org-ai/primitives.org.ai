---
'ai-database': minor
---

If a `~>` field found two records with the same id, of two types, only the first got an Edge record. Now both do. The same went for two relations whose names and ids give the same text when joined, such as those to `x` and to `x-Tool`. The later Edge gets an id that names the type of its target and starts with `_`, such as `_Job-needs-1-j-Tool-x`. Do not take ids of Edges apart: read `from`, `name`, `to`, `fromId` and `toId`.

Edge records that exist keep their ids, and no data has to be changed. A missing Edge is written when the record that has the field is created again.
