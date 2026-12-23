---
'ai-database': minor
---

**Behavior change:** with a provider that has no semantic search, a `~>` reference now looks for an existing record with the provider's text search, as the README describes. It uses the first record that contains the hint, or else the prompt, and creates one only if there is none. It always created one. To get a new record every time, use `->`, or create the record and pass its id.
