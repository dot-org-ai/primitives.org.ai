---
'ai-database': minor
---

A cascade goes on into the record that a reference to one of several types means, such as `->Company|Person`. It took the first type, so a `Company` with the same id got new records and its data went to the model, although nobody referred to it. A record of another type without such a namesake was left out. `cascadeTypes` now also counts for the type of these records.

So a cascade can make more model calls and new records than before, because it goes on into records that it left out. `maxDepth`, `cascadeTypes` and `maxGenerated` limit it.
