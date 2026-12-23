---
'ai-database': minor
---

`GenerationContext` kept only the last of two records with the same id, of two types. It now keeps both: they count towards `maxContextTokens`, and appear in `getAllGenerated()` and in the context text. `getById(id)` still returns the last one that was added. For the other, use the new `getById(id, type)`.
