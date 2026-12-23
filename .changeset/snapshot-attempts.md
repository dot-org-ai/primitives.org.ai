---
'digital-objects': minor
---

`createSnapshot()` with `timestamp: true` throws a `DigitalObjectsError` with the code
`SNAPSHOT_NOT_STORED` if the bucket refuses 10 keys in a row. With a bucket whose `put()` always
returns `null`, such as an incomplete stand-in in a test, it never ended. Nothing has to change in a
host.
