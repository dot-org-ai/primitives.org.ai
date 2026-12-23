---
'digital-objects': minor
---

The Worker of `digital-objects` no longer asks for the R2 bucket `digital-objects-storage`. It never
used the `STORAGE` binding, and a deployment failed if the bucket did not exist. `STORAGE` is also
gone from the `Env` type. If your own Worker uses such a bucket for snapshots, declare the binding
in your own `Env`. Existing buckets and their contents stay.
