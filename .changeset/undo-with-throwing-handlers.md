---
'ai-database': minor
---

Two repairs for handlers that throw in the memory store:

- If a handler also throws for the deletion that takes a record back, as one for `Post.*` can, the error of `create()` no longer says `Could not undo` about a record that is gone.
- `delete()` removes the relations of a record before it calls the handlers. Before, they stayed if a handler threw, and a new record with the same id had them.
