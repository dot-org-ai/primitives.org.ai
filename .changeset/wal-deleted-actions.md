---
'digital-objects': minor
---

**Log deleted actions, or a replay brings them back.** The WAL had no entry for them, so
`deleteAction()` and `unrelate()` since the last snapshot were undone. Append one of the new entries
after each: `deleteAction` with the ID and the content of the action, or `unrelate` with the subject,
verb and object.

**Update every Worker that replays the WAL before one logs the new entries.** Earlier versions skip
them without an error, and the deleted actions come back.

- `replayWAL()` stops at an entry of a type that it does not know, with the code
  `UNKNOWN_WAL_ENTRY`. Before, it skipped the entry and counted it as replayed.
- Restored actions have new IDs. If a replay cannot tell which action was deleted, it leaves it and
  reports the entry in a `ReplayGapError`. To avoid this, give `perform` entries an `id`, and make a
  new snapshot after you restore, before you write.
