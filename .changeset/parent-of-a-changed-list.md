---
'ai-database': patch
---

A single back reference to a list, such as `parent: '<-Parent.children'`, follows an update of the list. It gave the parent from before, because it read the relations, which an update did not change. A record that has no such list still counts by its relations.

If the parent stores a list, only the list counts. A relation that you add to it with `provider.relate()` no longer makes it the parent: put the id in the list with `update()`.
