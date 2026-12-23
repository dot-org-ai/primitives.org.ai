---
'digital-objects': minor
---

The ai-database adapter returns every record when the call has no limit, as ai-database expects.
Before, `list()`, `search()` and `related()` gave the first 100 without a warning, and `unrelate()`
removed only the first 100 copies of a relation. **Set a `limit` where you relied on the 100.**

- Update the NS Worker before the client. With an older NS, `list()` and `search()` without a limit or an order stop with an error. **`search()` with a `limit` or `orderBy` can leave out matches without an error**, and ignores the order, because an older NS does not know these options. `related()` stops with an error once it gets 100 records or more, because an older NS ignores the new `offset`.
- Without a limit, `related()` and every call with `orderBy` read page by page from an offset. If a
  record is deleted during the read, they can skip another.
- `related()` and `edges()` take an `offset`, on every provider. `NS` returns both in the order in
  which the edges were made.
- `unrelate()` of `DigitalObjectsService` removes every copy of the relation. Before, it removed
  one, so the things could stay related.
