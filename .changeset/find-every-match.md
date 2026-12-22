---
'digital-objects': minor
---

`find()` returns every match. Before, it gave the first 100 without a warning. **Use `list()` with
`where` and a `limit` where you relied on the 100.** Update the NS Worker before its clients:
`NSClient.find()`, and `list()` and `search()` of the ai-database adapter without a limit, now need
`GET /export/things`, and stop with an error if the NS does not have it.

- `find()` of `NS` refuses an answer of more than about 12 MB with a `ValidationError`. `NSClient`
  reads pages and has no such limit.
- `exportPage('things', after, filter)` takes a `noun`, a `where` and a `query`.
- `search()` of the ai-database adapter looks only in the given `fields`. Before, it ignored them.
  For this it reads every record of the type that meets `where`.
- `list()` and `search()` of the adapter, without a limit or an order, no longer skip a record when
  another is deleted during the read.
