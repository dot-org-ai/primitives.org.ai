---
'digital-objects': minor
---

The ai-database adapter returns every record when the call has no limit, as ai-database expects.
Before, `list()`, `search()` and `related()` gave the first 100 without a warning, and `unrelate()`
removed only the first 100 copies of a relation. **Set a `limit` where you relied on the 100.**

- Update the NS Worker together with the client. An older NS ignores the new `offset` of
  `related()`, so the adapter stops with an error when a record has 500 related things or more.
- `related()` and `edges()` take an `offset`, on every provider. `NS` returns both in the order in
  which the edges were made.
- `unrelate()` of `DigitalObjectsService` removes every copy of the relation. Before, it removed
  one, so the things could stay related.
