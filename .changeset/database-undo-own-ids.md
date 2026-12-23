---
'ai-database': minor
---

If a provider of your own ignores the id that it is given and returns another one, the undo of a failed `create()` now uses the returned `$id`. It used to look for the given id, so the record stayed and the error did not name it.
