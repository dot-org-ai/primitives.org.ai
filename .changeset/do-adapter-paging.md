---
'ai-database': minor
---

**Breaking:** `list()` and `search()` of `DOSqliteAdapter` refuse a `limit` or `offset` that is no number, such as `'1'` or `null`, as the other providers do. The routes of `DatabaseDO` still take a number as text.
