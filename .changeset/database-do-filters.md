---
"ai-database": minor
---

`DatabaseDO` no longer ignores a filter that it cannot read. It left such a filter out and returned
too many records. It now applies the filter or answers 400 and says which part is wrong.

**Behavior change** in what the object accepts:

- `where` and `orderBy` take any field name, such as `first-name`, except one with a double quote, a
  backslash, a control character or an empty part. They also take `$id`, `$type`, `$createdAt` and
  `$updatedAt`.
- An empty `$in` matches nothing. `$in` with `null` also matches records without the field, and
  `{ $ne: null }` matches those that have it. Any other operator, an empty object or an array is refused.
- `/query/search` and `/search/hybrid` apply `where`, which they ignored. `/query/search` also takes
  `orderBy`, `order` and `offset`. `/search/semantic` applies its filters before `limit`.
- A `limit` or `offset` that is not a whole number, zero or more, is refused, as are an unreadable
  date, `fields`, `minScore`, `maxDepth` and `cascadeDepth`. An unreadable `cascadeDepth` deleted
  everything that the record led to. `limit: 0` and `fields: []` find nothing.
- `/events` takes `_` and `%` as text, respects upper and lower case in `Post.*` and `*.created`,
  filters by `actor`, and refuses an unknown `cursor`. `/events/replay` applies `until` and
  understands `Post.*`.
- An empty value in a URL, such as `/rels?from_id=`, matches nothing instead of everything.

`search()` of the Durable Object adapter applies `orderBy`. `where` now has the same meaning in
`search()` as in `list()`, so `null` also matches records without the field. Both throw for a `where`
value of `undefined` or `NaN`.

**Action required:** deploy the Worker that contains `DatabaseDO` before one that uses the new
adapter, because the older object ignores the `where` of a search. In `DatabaseService`,
`semanticSearch()` and `hybridSearch()` refuse a `where`, which they ignored.
