---
'ai-database': minor
---

Three places knew only the first type of a union, such as `Person|Company`:

- A record that is generated for a parent of another type now refers to it with `<-Person|Company`. It also stores the type of the parent, in `owner$matchedType` for a field `owner`.
- A question in natural language tells the model every type. In the context for `setNLQueryGenerator()`, `to` is `'Person|Company'`.
- `db.Edge` has a record for each type, so `db.Edge.find({ to: 'Company' })` finds the relation. The id of the first stays, such as `Deal:owner`. The others are such as `Deal:owner:Company`. As before, the stored matches of a `~>` field replace those of the schema.
