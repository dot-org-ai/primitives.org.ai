---
'digital-objects': minor
---

`createSnapshot()` with `timestamp: true` throws a `DigitalObjectsError` with the code
`SNAPSHOT_NOT_STORED` if the bucket refuses 10 keys in a row.
