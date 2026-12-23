---
'@graphdl/core': minor
'ai-database': minor
---

A list alone no longer makes a cycle in the dependency graph, because it can be empty. `reports: ['->User']` in `User`, and `owner: '->Person.deals'` with its list `Person.deals`, were reported as cycles. A required single field still makes one, also beside a list.

- **Breaking:** the type of a `->` list is in `softDependsOn` of `buildDependencyGraph()`. It was in `dependsOn`, and had the record in its `dependedOnBy`. The edge has `isArray: true`, as before.
- **Breaking:** `detectCycles()` and `hasCycles()` do not report a cycle that needs a list, and `topologicalSort()` does not throw for one.
- `topologicalSort()` and `getParallelGroups()` still have the type of a list before the record. A type that can lead back to the record, also through another list or union, is left out of the result, and so is one whose own required types have a cycle.
- **Breaking:** the list of a back reference is no dependency. With `owner: '->Person.deals'` in `Deal`, `Person` comes before `Deal`, also for a union such as `'->Person|Company.deals'`. The list `Person.deals` counted as a dependency of `Person` on `Deal`. Its edge has `isBackReference: true`.
- **Breaking:** with `ignoreOptional`, a type counts as required if any field needs it. Only the first field between two types counted, so with `backup: '->Person?'` before `owner: '->Person'`, `owner` was ignored. The order now has `Person` first, and a cycle of such required fields is reported, as it is without `ignoreOptional`.
