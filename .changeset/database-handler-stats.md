---
'ai-database': minor
---

`stats().concurrency` of the memory provider counts the event handlers that `emit()` and writes run, or that wait for a slot. It counted only those of `replayEvents()`.

The README now says that the limit of 10 seconds for handlers over RPC is per event. A `create()` emits two, so slow handlers can delay it by about 20 seconds.
