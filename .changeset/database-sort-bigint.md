---
'ai-database': minor
---

`orderBy` no longer throws in `MemoryProvider` for a field whose value is a list or an object that holds a `BigInt`. It is sorted as text, with the `BigInt` as a number.
