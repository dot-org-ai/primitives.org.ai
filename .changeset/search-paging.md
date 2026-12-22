---
'digital-objects': minor
---

`search()` applies `orderBy`, `order` and `offset`, which it ignored, and takes a new option `noun`.
All are applied before the limit, on the memory provider, `NS`, `NSClient` and
`DigitalObjectsService`.

`search()` of the ai-database adapter uses `noun`. Before, it filtered by type after the limit, so
matches of other types could leave too few results, or none. Update the NS Worker together with the
client: an older one ignores these options, so results can again be too few and in another order.

`NS` answers an `orderBy` that is no field name with status 400 instead of 500, for lists and
searches.
