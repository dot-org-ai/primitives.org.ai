---
'digital-objects': minor
---

**Deploy the Worker that hosts `NS` before the Workers that call it through `NSClient`.** With an
earlier `NS`, an `update()` or `updateMany()` that sets a field to `undefined` now throws a
`ServerError` with status 501 that says to update the NS Worker. By then the `NS` has stored the
rest of the update, and in a batch the other updates too. Until now the call reported success and
the field kept its value. An `ai-database` migration that removes or renames a field over such an
`NS` therefore fails, where it used to set the field to `null`. Run it again after the update of the
NS Worker, and it finishes, `renameField` too: the records that it reached before then have the value
under both names, and the second run removes the old one. Do not write to the new field in between,
because the second run copies the old value over it.

Over such an `NS`, `replayWAL()` through `NSClient` also stops with that error at an entry that
removes a field, and the entries after it are not replayed. Run it again after the update, and it
finishes. When `ai-database` undoes a creation that failed, it cannot remove a field that the
creation added to an existing record. The error then says `Could not undo` and names the record, and
the field keeps the value, also after the update. Remove it yourself.

No bindings, migrations or variables change.

**Update every process that replays a WAL before those that append to it.** An earlier version
ignores the names of the removed fields, and leaves the fields as they were.

`NSClient.update()` and `updateMany()` now remove a field that is set to `undefined`, as `NS` and
the memory provider do. `appendWAL()` keeps the names of such fields too, in `remove`, so
`replayWAL()` removes them. Entries that are already in the log have lost those names.
