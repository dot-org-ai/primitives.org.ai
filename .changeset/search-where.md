---
'digital-objects': minor
---

`search()` applies `where`, before the limit. The memory provider, `NS`, `NSClient`,
`DigitalObjectsService` and the ai-database adapter ignored it and returned every match of the
query. It has the same rules as in `list()`: values are compared with their types, and an invalid
field name is refused.

`GET /search` reads it from `where.<field>` parameters. Update the NS Worker together with the
client: an older one ignores them. The client then filters the answer itself, so nothing wrong is
returned, but there can be fewer things than the limit allows.
