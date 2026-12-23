---
'ai-workflows': minor
'digital-objects': minor
---

- The result of `restoreSnapshot()` of `digital-objects` has `newerVersion` if a newer version made the snapshot. Without `strict`, the counts looked like a full restore.
- A `StateMachineDurableObject` of `ai-workflows` refuses a stored state with the mark of a later form, and writes nothing. This is for later releases: what is stored now has no mark and does not change. Versions before this one do not know the mark: once a later release has stored a state in a later form, they start the machine again and overwrite that state.
