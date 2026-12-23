---
'ai-database': minor
---

If a provider of your own ignores the id that it is given and returns another one, the undo of a failed `create()` now uses the returned `$id`. It used to look for the given id, so the record stayed and the error did not name it.

- Return the `createdAt` of the record too. The undo removes the record only if that time lies within the call of your `create()`. Without a `createdAt`, or if the clock of your store differs, every such record stays and is named after `Could not undo:`. The reason is that your provider could have answered with a record that it already had.
- If your provider stores a record under an id of its own and then reports an error, nobody knows that id. The record stays and is not named.
