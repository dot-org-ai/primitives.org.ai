---
'digital-objects': minor
---

`where`, `orderBy` and `order` now work in `listActions()`, `related()` and `edges()`, in the memory provider, `NS` and `NSClient`. The types had them, and they were ignored, so that you got every record. `NSClient` also sends every status of `listActions({ status: [...] })`, not only the first, and `limit: 0`. An empty list of statuses finds nothing. Update the NS Worker first: an older one ignores the order and all statuses but the first. It also applies the limit before `where`, so a new client that gives both gets too few records.

**Breaking:** the types `SemanticSearchOptions` and `HybridSearchOptions` are gone. No method took them.
