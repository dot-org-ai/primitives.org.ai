---
'ai-database': minor
---

`createEntityOperations()` now finds and creates the records of `->` and `~>` references in the same way as `DB()`. **Behavior changes** for its callers:

- A record that a `~>` reference finds is no longer changed. `$matchedType` and `$similarity` were written to it. The new record gets `<field>$matched: true`.
- `draft()` followed by `resolve()` calls the model for the references. They got placeholder text, even with generation on. `resolve()` also returns `$type`.
- The model gets the prompt of the field, such as `Who wrote it?`. It got a text that `draft()` made up. A hint still reaches it with the other fields of the record.
- With generation off, the created record gets `0` for a required number and `false` for a required boolean, and nothing for an optional string. A `<-` field of it no longer stores the id of the new record.

With `DB()` as well, a list field of such a record, such as `tags: ['string']`, gets a list as its placeholder with generation off. It got a string.
