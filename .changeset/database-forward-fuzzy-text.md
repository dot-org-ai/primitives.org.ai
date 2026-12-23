---
'ai-database': minor
---

**Behavior change:** with a provider that has no semantic search, a `~>` reference now links an existing record if one of its declared text fields is equal to the hint. Case and space around the text do not matter. It always created a record. It still creates one if no text is equal, or if there is no hint, and thresholds do not apply. To get a new record every time, use `->`, or create the record and pass its id.

Each hint now costs at least one `search()` per type, which scans the type.
