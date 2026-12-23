---
'ai-database': minor
---

`orderBy` sorts the same in every provider of this package, as `DatabaseDO` does: numbers by value, then text by code point, then records whose field is missing or `null`. `true` and `false` count as 1 and 0. Descending is the reverse.

**Behavior change:** lists that sort by a field with missing, `null` or mixed values come back in another order.

- `MemoryProvider` left records with `null`, or with text among numbers, anywhere in the list.
- `DurableProvider` put missing and `null` values first. It threw `unsupported_order` for a field that mixes types or holds objects, and now sorts it.
- The RDB adapter had no fixed order for a field that mixes types.
- `PostgresProvider` put `true` and `false` before all numbers. `ClickHouseProvider` sorted them as text.

A list that continues with `offset` from a page read before the upgrade can skip or repeat records. `createDigitalObjectsProvider()` already sorts missing values last, but still has no fixed order for a field that mixes types.
