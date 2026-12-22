---
"ai-database": minor
---

All providers read paging, action filters and `toJSON()` in the same way.

**Behavior change:**

- `limit: 0` returns nothing. The memory provider returned everything for `list()`, `search()`,
  `listEvents()` and `listActions()`, `ClickHouseDurableProvider` for `listActions()`, and a vector
  search returned one result. Leave `limit` out, or pass `Infinity`, to get every match. A vector
  search does not take `Infinity`.
- A `limit` or `offset` that is `NaN`, a fraction, negative or beyond `Number.MAX_SAFE_INTEGER` throws a
  `ValidationError`. It reached the database, or was ignored.
- `list()` and `search()` throw for an `order` other than `asc` or `desc`. They sorted ascending.
- `queryActions()` returns nothing for an empty list of statuses, and throws for an unknown status. It
  accepts the earlier words that `listActions()` of the service accepts, such as `done`. In the memory
  provider, `listActions()` also throws for an unknown status.
- `queryActions()` finds nothing for a role whose value is not text, on every provider.
- Objects with a `toJSON()` method are rejected if it returns a key such as `__proto__`.

Reading the owner of a one-to-one relation from its target reads records 1000 at a time and stops at
the first match. It read the whole type at once. If a type has more than one page and none matches, it
reads the whole type once more, because a record deleted meanwhile can hide another one.
