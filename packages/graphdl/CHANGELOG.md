# @graphdl/core

## 0.6.0

### Minor Changes

- db365a1: Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

  One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.

- 1ed9f71: A list alone no longer makes a cycle in the dependency graph, because it can be empty. `reports: ['->User']` in `User`, and `owner: '->Person.deals'` with its list `Person.deals`, were reported as cycles. Only required types that need each other make one, also beside a list.

  - **Breaking:** the type of a `->` list is in `softDependsOn` of `buildDependencyGraph()`. It was in `dependsOn`, and had the record in its `dependedOnBy`. The edge has `isArray: true`, as before.
  - **Breaking:** `detectCycles()` and `hasCycles()` do not report a cycle that needs a list, also with `!`, and `topologicalSort()` does not throw for one.
  - `topologicalSort()` and `getParallelGroups()` still have the type of a list before the record. A type that needs the record itself, or that cannot be created at all, is left out of the result.
  - **Breaking:** the list of a back reference is no dependency. With `owner: '->Person.deals'` in `Deal`, `Person` comes before `Deal`, also for a union such as `'->Person|Company.deals'`. The list `Person.deals` counted as a dependency of `Person` on `Deal`. Its edge has `isBackReference: true`.
  - **Breaking:** with `ignoreOptional`, a type counts as required if any field needs it. Only the first field between two types counted, so with `backup: '->Person?'` before `owner: '->Person'`, `owner` was ignored. The order now has `Person` first, and a cycle of such required fields is reported, as it is without `ignoreOptional`.

- b816b65: You can now write a startup as one YAML or JSON file and check it. The format is experimental, and may change until it has been shown to fit real startups. `autonomous-startups/definition` has `parseDefinition`, `checkDefinition`, `checkChange`, which compares a file with the published one, and `digest`, which does not depend on the order of fields. `takenAway` names what a release takes away from buyers. The command `npx -p autonomous-startups check-startup FILE [--previous FILE]` checks files. Every check lists all problems and says what to write instead. The records of a startup come from a dataset or from its own code, whose digest the command checks.

  Each part is also available alone, without the rest of its package: types and operation signatures in `@graphdl/core/definition`, offers in `business-as-code/offer`, and the product in `digital-products/definition`.

- 8a7e1f6: A type that a relation names twice, as in `->Person|Person`, counts once. The schema had two Edges for it. A relation that names only one type is no union, so its field has no `unionTypes`.
- 2b2f098: The dependency graph and the validation look at every type of a union such as `owner: '->Person|Company'`. They saw only `Person`.

  - **Breaking:** `validateGraph()` reports each unknown type. `->Person|Ghost` was valid.
  - **Breaking:** `parseSchema()` of `ai-database` refuses an unknown type also in a union that starts with the type itself, such as `->Deal|Ghost` in `Deal`. `DB()` did so before.
  - **Breaking:** `buildDependencyGraph()` has an edge with `isUnion: true` to each type of a union. The types are in `softDependsOn`, because a record needs only one of them. The first type was in `dependsOn`, and had the record in its `dependedOnBy`.
  - **Breaking:** `topologicalSort()` and `getParallelGroups()` have every type of a required `->` union before the record, and no longer only the first. A type that needs the record itself, or that cannot be created at all, is left out of the result. `getAllDependencies()` has every type.
  - A union makes a cycle only if no record of any of its types can be created, as in `Deal: { owner: '->Person|Company' }` where both need a `Deal`. Then `detectCycles()` reports it, and `topologicalSort()` throws, as before. If one type is possible, neither happens. Both did so before if the first type led back.

  The cascade of `ai-database` does not use these functions. What it generates, and in which order, is the same.

- 0cbc01e: A union can have a back reference: with `owner: '->Person|Company.deals'`, both `Person` and `Company` have `deals`. It works with `->`, `~>`, `<-` and lists. Before, `await deal.owner` gave the id only, no type had `deals`, and a record that needed a generated owner could not be created. `->Person|Person.deals` keeps its back reference too.

  - `db.Edge` has a record for each type and for each `deals`.
  - **Breaking** for TypeScript: the inferred type of `owner` is `Person | Company`, and for `->Author.posts` it is `Author`. It was `string`, although the value is a record. Code that reads such a field as a text, or `find({ author: 'id' })`, no longer compiles. An id still works in `create()` and `update()`.
  - `getReferencingEntities()` of `@graphdl/core` finds a reference by every type of a union.
  - **Breaking:** `Graph()` refuses a back reference that is not after the last type, as in `->Person.deals|Company`, which gave a back reference with the name `deals|Company`. `DB()` refused it before, and now says which form works.

### Patch Changes

- 1f33c19: The packages on npm hold only what you need: the output, its sources for the source maps, the README, the changelog and the license if there is one. Tests, build logs, configuration files and the `examples` folders are gone; the examples are in the repository. Files and folders whose name starts with a dot, such as `.env`, `.dev.vars` and `.wrangler`, are never packed.

  The source maps of `ai-database`, `ai-evaluate`, `digital-objects`, `human-in-the-loop` and `@graphdl/core` now find their sources, so "go to definition" opens the TypeScript code. `ai-evaluate` also has its changelog and `MIGRATION.md`, `autonomous-startups`, `worklists`, `@graphdl/core` and `@org.ai/config` have their changelog.

## 0.5.0

### Minor Changes

- 01782a8: Add `bindScalarTypes(graph, types)` to resolve named scalars to their primitive
  storage types without adding relationship edges. The original `Graph(input)`
  behavior and explicitly declared relationships are unchanged.
- 55fa1ae: Add an opt-in SQLite Durable Object owner, replayable journal delivery and scoped database provider. Expose versioned operation assembly and GraphDL behavior declarations. Existing applications keep their current storage defaults.

  Expose verified CDC reads for canonical raw and Pipelines journal files. Preserve the v1 writer and reject unsupported schemas before advancing delivery.

  Share reads across concurrent database projections and resolve nested relations by
  type and ID. Reject incomplete behavior plans before starting a simulation.
  SQLite upgrades now check imported orders against the same print floor as replay.
  Re-linking a previously claimed order preserves the last issued print.
  Validate projection results before pinning the first successful snapshot.

  Database iteration now saves resumable checkpoints in the action result.
  Persisted items require stable, unique IDs. A failed notification or checkpoint
  stops iteration without repeating a successful item.

- 98d60ca: Add an opt-in `Graph(input, { profile: 'noun@1' })` reader for required-only fields, indexed unique fields, inline enum values and explicit reference objects. Existing `Graph(input)` calls retain the original modifier semantics.

## 0.4.0

### Minor Changes

- aff0c81: Fold content-derived-id primitive into @graphdl/core (consolidate accidentally-scoped @primitives/content-derived-id).

  The canonical sha256-prefix-12 content-derived ID generator (`{type}_{12hex}` format with key-sorted JSON canonicalization, plus the FNV-1a → sha256 migration helper) now lives inside `@graphdl/core` under `src/ids/`.

  Two ways to import:

  - Subpath: `import { deriveContentId, canonicalize } from '@graphdl/core/ids'`
  - Root: `import { deriveContentId, canonicalize } from '@graphdl/core'` (re-exported for convenience)

  The standalone `@primitives/content-derived-id` package is removed — it was accidentally scoped under `@primitives/`, an npm scope we do not own, and is content-addressing machinery that belongs alongside graphdl's noun/verb/relationship primitives.
