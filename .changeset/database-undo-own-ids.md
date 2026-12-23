---
'ai-database': minor
---

If a provider of your own returns another `$id` than it was given, even only in another spelling, the undo of a failed `create()` leaves that record, and names it by the returned `$id` after `Could not undo:`. The undo cannot tell whether your provider made the record or had it before. Until now the record stayed too, but the error did not name it. To have such records removed, store them under the given id.

- The undo also leaves and names changes to such a record, and its relations to records that the `create()` did not make.
- This also goes for an id that contains the given one, such as `t_<id>`.
- If your provider returns a record that the same `create()` made before, the undo removes it with that one, and does not name it.
- One case stays open. If your provider makes a record under the given id and also returns it to another caller, as an upsert by name can, a failing first call deletes the record that the other one relies on.
- If your provider stores a record under an id of its own and then reports an error, nobody knows that id. The record stays and is not named.
