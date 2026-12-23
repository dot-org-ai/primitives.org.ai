---
'digital-objects': minor
---

- `replayWAL()` no longer brings an action back if its `deleteAction` entry comes before its
  `perform` entry.
- A replay that deletes many of many equal relations reads them once, not once for each deletion.
- Snapshots that one process makes in one millisecond get different timestamps. With
  `timestamp: true`, this also holds for several processes, and the key no longer has a random part.
- `replayWAL()` and `compactWAL()` refuse a bare timestamp that two stored snapshots with different
  contents have. Pass the result of `createSnapshot()` instead: it always names the right one.
