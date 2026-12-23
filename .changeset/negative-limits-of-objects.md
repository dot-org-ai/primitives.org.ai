---
'digital-objects': minor
---

**Breaking:** a negative `limit` or `offset` throws a `ValidationError` in every provider, as in ai-database. With `NS`, a negative `limit` gave every record, also above the highest limit. The memory provider left out records at the end, and with a negative `offset` it started from there.

The adapter for ai-database refuses the same in `list()` and `search()`, also without an `orderBy` and with `fields`. There, `offset: -1` gave the last record, `NaN` none and `1.5` a wrong page.
