---
"ai-database": minor
---

`search()` of the Durable Object adapter applies `where` and `offset` before `limit`. It cut the
results to `limit` first, and so returned too few records, or none on a later page. A search with
`where` now reads all matches from the object, so expect larger responses.
