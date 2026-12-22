---
"ai-database": minor
---

`search()` and `list()` of the Postgres and ClickHouse providers follow the memory provider.

- **Behavior change:** without `limit` they return every match. `list()` stopped at 1000 records and
  `search()` at 100, without saying so. Pass `limit` and `offset` to read a large type in pages.
- `search()` applies `where`, `offset`, `fields` and `minScore`, puts the best match first instead of
  ordering by id, and treats `%` and `_` as text. `list()` applies `orderBy`.
- **Behavior change:** `queryActions()` also returns every match without `limit`. It stopped at 1000
  actions without saying so. Actions of the same moment are ordered by id, so that pages do not repeat
  or skip any. A negative or non-numeric `limit` or `offset` throws.
- **Action required** if you wrote your own `ClickHouseHttpFetcher`: filters, sorting and searches now
  pass a third argument, `params`. Send each entry as the URL parameter `param_<name>`, escaped as its
  documentation says. Until then ClickHouse rejects these queries. `createClickHouseHttpFetcher()`
  needs no change.
- On ClickHouse, all three now reject when the server breaks off a response, instead of returning nothing.
