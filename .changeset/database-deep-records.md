---
'ai-database': minor
---

One record with data nested more than 1,000 levels deep no longer breaks these parts of `DatabaseDO` for its type. SQLite cannot read such JSON, so they failed for all records of the type:

- filters on a field, and sorts by one
- `@unique`, when a record is created or changed and when a schema is set over existing records

The object now does this work itself in that case, with the same results, and `@unique` holds for the deep record too. It then reads the records of the type one by one. Such records are stored as before. SQL of your own in `POST /schema/migrate` still fails if it uses a JSON function on such a record.
