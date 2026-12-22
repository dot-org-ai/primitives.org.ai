---
"digital-objects": minor
---

Add `bindOwner()`, `accepted()` and the `Answer` and `ScopeOwners` types to
`digital-objects/scope`. `bindOwner(owners, grant, binding)` checks a grant before every
call and resolves to the Durable Object that owns its scope. It refuses a missing scope or
binding with an error that says what to configure.

`digital-objects/creation-times` exports `ascendingDates()`, a clock whose dates never repeat.
