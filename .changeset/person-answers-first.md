---
'human-in-the-loop': minor
---

A notification to a person no longer overwrites what the person says while its delivery is recorded, and `notify()` does not throw then. `LifecycleStore` has the new optional method `claim(id, claimedBy)`, which must check and write in one step. `LifecycleStoreMemory` has it. **If you have your own store, add it:** without it, a short gap remains.
