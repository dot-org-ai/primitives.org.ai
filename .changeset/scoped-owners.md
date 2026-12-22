---
'digital-objects': minor
---

Add `bindOwner()`, `putAll()`, `accepted()` and the `Answer` and `ScopeOwners` types to
`digital-objects/scope`. `bindOwner(owners, grant, binding)` checks a grant before every
call and resolves to the Durable Object that owns its scope. It refuses a missing scope or
binding with an error that says what to configure. After a failed call, the next one reaches
the object through a new stub. The failed call is not repeated, because it may have had an
effect. `putAll(storage, entries)` stores all entries or none.

`digital-objects/creation-times` exports `ascendingDates()`, a clock whose dates never repeat.
