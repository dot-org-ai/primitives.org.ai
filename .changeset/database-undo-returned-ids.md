---
'ai-database': minor
---

More about providers of your own that return another `$id` than they were given, when a `create()` fails and is undone:

- An id that contains the given one, such as `t_<id>`, now counts as another id for changes and relations too. The undo leaves and names them, as it already did with the record itself.
- If your provider returns a record that the same `create()` made before, the undo removes it with that one, and does not name it. It was named although it was gone.
- One case stays open. If your provider makes a record under the given id and also returns it to another caller, as an upsert by name can, a failing first call deletes the record that the other one relies on.
