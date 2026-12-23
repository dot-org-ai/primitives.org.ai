---
'ai-workflows': minor
'digital-objects': minor
---

- The result of `restoreSnapshot()` of `digital-objects` has `newerVersion` if a newer version made the snapshot. Without `strict`, the counts looked like a full restore.
- A `StateMachineDurableObject` of `ai-workflows` refuses a stored state with the mark of a later form, and writes nothing. This is for later releases: what is stored now has no mark and does not change. Going back to a version before this one still destroys the state.
