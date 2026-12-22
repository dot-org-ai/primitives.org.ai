---
'ai-database': minor
---

**Behavior change:** `DatabaseDO` sorts and compares as the memory, PostgreSQL and ClickHouse providers do.

- Records without the `orderBy` field, or with `null` in it, come last. They came first. With `order: 'desc'` they come first, not last.
- `true` no longer equals `1`, and `false` no longer equals `0`, in `where`. `$gt`, `$gte`, `$lt` and `$lte` skip booleans. If records hold `1` or `0` for a flag, query for that number.

A list that continues with `offset` from a page read before the upgrade can skip or repeat records if it sorts by a field that some records lack.
