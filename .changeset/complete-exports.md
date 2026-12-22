---
'digital-objects': minor
---

**Backups made before this release can be incomplete.** `exportJSONL()`, `exportToR2()` and
`createSnapshot()` kept only the first 100 things of each noun and the first 100 actions, and left
out things whose noun was not defined. They gave no error. Make new backups after you update.

They now hold every record that stays from the start of the export to its end. What is written
meanwhile may be missing, so stop the writes if the parts must agree.

- Update the NS Worker before a client exports from it. An older NS refuses with an error.
- `exportLines()` gives the export one line at a time, for data that does not fit in memory.
  `importJSONL()` accepts it.
- `exportPage()` is new on the memory provider, `NS`, `NSClient` and `DigitalObjectsService`. It is
  optional for providers of your own. If you implement `DigitalObjectsAPI`, add it.
- `replayWAL()` and `compactWAL()` handle more than 1,000 entries. Before, they ignored the rest.
- `NS` keeps action data that is `false`, `0` or an empty string. Before, it was lost.
- `exportPage()` refuses any kind but `things` and `actions`.
