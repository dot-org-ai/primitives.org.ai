---
'ai-database': minor
---

If a listener of `Relation.created` throws a `ValidationError`, the memory provider has stored the relation by then. The undo of the failed `create()` or transaction now removes that relation if one of its records is new and has a generated id, and otherwise names it after `Could not undo:`. It stayed without a word before.
