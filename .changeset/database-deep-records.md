---
'ai-database': minor
---

One record with data nested more than 1,000 levels deep no longer breaks `DatabaseDO` for its type. SQLite cannot read such JSON, so every filter on a field, and every sort by one, failed for all records of the type. The object now applies them itself in that case, with the same results. Such records are stored as before, and nothing has to be changed.
