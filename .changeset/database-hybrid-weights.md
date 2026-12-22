---
'ai-database': minor
---

`/search/hybrid` of `DatabaseDO` refuses an `ftsWeight`, `semanticWeight` or `rrfK` that is not a number, zero or more, with status 400. It computed scores with whatever it got. Send numbers, not text such as `"0.7"`.

The pages about queries now list the operators that each provider supports. They named many that no provider has, such as `$contains`, `$exists`, `$or` and `$rel`.
