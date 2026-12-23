---
'digital-objects': minor
---

`where`, `orderBy` and `order` now work in `listActions()`, `related()` and `edges()`, in the memory provider, `NS` and `NSClient`. The types had them, and they were ignored, so that you got every record. `NSClient` also sends every status of `listActions({ status: [...] })`, not only the first, and `limit: 0`. An empty list of statuses finds nothing. Update the NS Worker too: an older one ignores the order and all statuses but the first.

**Breaking:** the types `SemanticSearchOptions` and `HybridSearchOptions` are gone. No method took them.
