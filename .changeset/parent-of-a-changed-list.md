---
'ai-database': patch
---

A single back reference to a list, such as `parent: '<-Parent.children'`, follows an update of the list. It gave the parent from before, because it read the relations, which an update does not change. A record that has no such list still counts by its relations.
