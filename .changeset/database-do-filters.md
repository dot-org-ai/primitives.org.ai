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
  `{ $ne: null }` matches those that have it. `$eq` and `$nin` are new. As with `$ne`, a record without
  the field does not match `$nin`. Any other operator, an empty object or an array is refused.
- `/query/search` and `/search/hybrid` apply `where`, which they ignored. `/query/search` also takes
  `orderBy`, `order` and `offset`. `/search/semantic` applies its filters before `limit`.
- A `limit` or `offset` that is not a whole number, zero or more, is refused, as are an unreadable
  date, `fields`, `minScore`, `maxDepth` and `cascadeDepth`. An unreadable `cascadeDepth` deleted
  everything that the record led to. `limit: 0` and `fields: []` find nothing. A blank value, such as
  `cascadeDepth=` or `limit=`, is refused too, and so is an `order` other than `asc` or `desc`.
- Requests that list, search, traverse, replay or delete refuse an option they do not know, one given
  twice, and options in the URL of a request that takes a JSON body. `?cascade=true&depth=1` deleted
  everything that the record led to. `/traverse/filter` never applied `direction` and `maxDepth`, and
  refuses them. A body that is not a JSON object gets 400, also for `/rels/delete`.
- `/events` takes `_` and `%` as text, respects upper and lower case in `Post.*` and `*.created`,
  filters by `actor`, and refuses an unknown `cursor`. `/events/replay` applies `actor` and `until`,
  and understands `Post.*`.
- A blank text filter in a URL, such as `/rels?from_id=`, matches nothing instead of everything.

`search()` of the Durable Object adapter applies `orderBy`. `where` now has the same meaning in
`search()` as in `list()`, so `null` also matches records without the field. Both throw for a `where`
value of `undefined` or `NaN`, and for an `order` other than `asc` or `desc`.

**Action required:** deploy the Worker that contains `DatabaseDO` before one that uses the new
adapter. With an older object, `search()` ignores `where`, `offset`, `orderBy` and `limit: 0`, and so
returns too many records. To roll back, go in the reverse order: first the Workers that use the
adapter, then the one that contains `DatabaseDO`.

In `DatabaseService`, `semanticSearch()` and `hybridSearch()` refuse a `where`, which they ignored.
