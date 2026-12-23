---
'ai-database': minor
---

Without semantic search, `create()` over the RDB adapter reads each type that `~>` and `<~` look in once, and again only after it updates a record of that type. It used to read the whole type for every hint, and again for every 1,000 results. The records of the type stay in memory until the `create()` ends. A hint finds what the same `create()` has made, but not what others write to the type after it was read. A long `create()` can therefore make a duplicate of a record that another caller has just added, or link one that has been deleted or renamed.

A provider of your own whose `search()` reads the whole type can set `searchReadsAll: true` to get the same. Its `list()` without a limit must then return every record of the type.
