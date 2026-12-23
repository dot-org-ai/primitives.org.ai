---
'@graphdl/core': minor
'ai-database': minor
---

A type that a relation names twice, as in `->Person|Person`, counts once. The schema had two Edges for it. A relation that names only one type is no union, so its field has no `unionTypes`.
