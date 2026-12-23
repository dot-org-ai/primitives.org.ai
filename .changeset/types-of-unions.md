---
'@graphdl/core': minor
'ai-database': minor
---

The dependency graph and the validation look at every type of a union such as `owner: '->Person|Company'`. They saw only `Person`.

- **Breaking:** `validateGraph()` reports each unknown type. `->Person|Ghost` was valid.
- **Breaking:** `parseSchema()` of `ai-database` refuses an unknown type also in a union that starts with the type itself, such as `->Deal|Ghost` in `Deal`. `DB()` did so before.
- **Breaking:** `buildDependencyGraph()` has an edge with `isUnion: true` to each type of a union. The types are in `softDependsOn`, because a record needs only one of them. The first type was in `dependsOn`, and had the record in its `dependedOnBy`.
- **Breaking:** `topologicalSort()` and `getParallelGroups()` have every type of a required `->` union before the record, and no longer only the first. A type that can lead back to the record, also through another union, is left out of the result, and so is one whose own required types have a cycle. `getAllDependencies()` has every type.
- A union no longer makes a cycle: `detectCycles()` does not report one, and `topologicalSort()` does not throw for one.

The cascade of `ai-database` does not use these functions. What it generates, and in which order, is the same.
