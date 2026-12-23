---
'digital-objects': minor
---

`unrelate()` with an empty id no longer misses its relation when another action is deleted
meanwhile, and it no longer keeps every action in memory. With an empty id, `unrelate()` and the
`hasRelation()` of the ai-database adapter read all actions with `exportPage()`, so update the NS
Worker before a client that calls either through `NSClient`. An older Worker answers with an error.

A provider of your own without `exportPage()` gets an error in two cases that lost records without a
warning before: when records move while `unrelate()` with an empty id reads them, and when an export
or a snapshot reads from a provider that gives only one record per page.
