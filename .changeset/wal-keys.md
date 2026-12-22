---
'digital-objects': minor
---

**The WAL could lose entries.** Two entries with the same millisecond had the same key, so the second
replaced the first. An entry from a clock that was behind could be skipped by a replay, or deleted by
`compactWAL()` before a snapshot held it. Update every Worker that appends, replays or compacts:
one that is not updated can still lose entries in these ways. Then make a new snapshot.

- Each entry has its own key, and entries sort in the order in which they were written, also across
  writers, restarts and clock changes. Entries of earlier versions are read with them.
- Appends that one process starts in the same millisecond are replayed in the order of the calls,
  whichever reply of R2 comes first.
- `appendWAL()` lists the WAL before it writes, so it usually costs two R2 Class A operations instead
  of one. A writer whose clock is behind needs one more list for each 1,000 later entries.
- `createSnapshot()` records which entries it covers. **`compactWAL()` deletes only those.** Without a
  snapshot from this version it deletes nothing and returns 0. Before, `compactWAL(r2, namespace)`
  deleted everything, also what no snapshot held.
- `replayWAL()` and `compactWAL()` accept the snapshot itself instead of its timestamp. They refuse
  one of another namespace.
- **Add `id: action.id` to your `perform` entries.** An action performed around the start of a
  snapshot can be in both the snapshot and the replayed WAL. Without the ID it is performed twice.
- `replayWAL()` no longer stops at an update of a missing thing. It replays the rest, and throws a
  `ReplayGapError` at the end if no later entry deletes or replaces that thing.
- After it deletes the last entry, `compactWAL()` leaves one small `_compacted.json` object. Keep it.
- `appendWAL()` refuses a timestamp with more than 13 digits, such as one in microseconds.
- A dated snapshot no longer replaces another one of the same millisecond.
- A bucket of your own needs `list()` for `appendWAL()` and `createSnapshot()`.
