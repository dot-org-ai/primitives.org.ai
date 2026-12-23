---
'ai-database': minor
---

If several hints of a `~>` list find the same record, the list has its id once, in the place of the first. It was there once for each hint. So the list can be shorter than the list of hints: do not match the two by position. `onResolved` is called once for the record. Stored lists stay as they are.
