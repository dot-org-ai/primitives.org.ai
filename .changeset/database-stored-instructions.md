---
'ai-database': minor
---

`DB()` no longer stores the `$instructions` of a type on its records. It did so for each new record with a required reference, so a search for a word of the instructions found all of them. `resolve()` does not return `$instructions` any more either.

Records that have it keep it, and nothing reads it. To remove it, update each record with `{ $instructions: undefined }`, for example in a `transformData` migration.
