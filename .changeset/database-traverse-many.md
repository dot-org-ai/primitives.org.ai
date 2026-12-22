---
'ai-database': minor
---

`DatabaseDO` failed with status 500 when `/traverse` or `/traverse/filter` found more than 100 related records. It now returns all of them. `/traverse` also refuses a `direction` other than `in`, `out` or `both` with status 400. Before, it followed outgoing relationships, or incoming ones if only `to_id` was given.
