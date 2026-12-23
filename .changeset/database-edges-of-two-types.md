---
'ai-database': minor
---

If a `~>` field found two records with the same id, of two types, only the first got an Edge record. Now both do. The id of the second Edge ends in the type of its target.

Edge records that exist keep their ids, and no data has to be changed. A missing Edge is written when the record that has the field is created again.
