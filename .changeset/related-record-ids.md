---
"ai-database": patch
---

Resolve related records in `$instructions` templates from the schema's declared relation instead of the shape of the ID. A plain ID such as `brand` now resolves like `brand-1`, including to any member of a union relation. A declared scalar keeps its value even when it matches a record, and a bare `{relation}` renders the record's ID instead of `[object Object]`.

Template values are now inserted literally. A value that contains `$&` or `{braces}` no longer changes the surrounding instructions.
