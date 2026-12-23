---
'digital-objects': minor
---

`orderBy` gives the same order in the memory provider, in `NS` and in ai-database: numbers, with
`true` and `false` as 1 and 0, then text by code point, then things without the field or with
`null` in it. `order: 'desc'` is the reverse.

- `NS` gave things without the field first, and last with `desc`. Update the NS Worker to change
  this for its clients. If you read page by page with `orderBy` during the update, start again.
- The memory provider had no fixed order for a field that mixes numbers and text.
