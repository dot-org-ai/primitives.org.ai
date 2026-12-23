---
'ai-database': minor
---

`orderBy` sorts `Infinity` and `-Infinity` as a missing value in `MemoryProvider` too: last, or first when descending. The databases did so already, because JSON has no `Infinity` and stores it as null. To sort such a value first or last, store a large or a small finite number.
