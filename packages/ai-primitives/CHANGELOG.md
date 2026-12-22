# ai-primitives

## 2.1.0

### Minor Changes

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

- f9a5c0c: Make the packages that depended on `org.ai` installable with npm again. `org.ai@0.0.1` on npm has `workspace:` ranges and no built files, so `npm install` failed for `ai-primitives`, `autonomous-agents`, `autonomous-startups`, `business-as-code`, `digital-tasks`, `digital-tools`, `digital-workers`, `human-in-the-loop` and `services-as-software`. No published package depends on `org.ai` now, and `human-in-the-loop` no longer lists it as a peer.

  `@org.ai/types` now has the types and functions that these packages used from `org.ai`: `Role`, `Team`, `Goal`, `KPI`, `OKR` and their related types, `createRole`, `createTeam`, `isRole`, `isTeam`, `isGoal`, `isKPI`, `isOKR`, `calculateProgress`, `calculateProgressPercent`, `isOnTrack` and `calculateGap`. If you import them from `org.ai`, import them from `@org.ai/types` instead. The exports of the other packages do not change.

### Patch Changes

- Updated dependencies [8d48d2b]
- Updated dependencies [ab656ef]
- Updated dependencies [40c62a1]
- Updated dependencies [64af629]
- Updated dependencies [2a8ca34]
- Updated dependencies [6cfb42b]
- Updated dependencies [cf1a6e4]
- Updated dependencies [d58d6a4]
- Updated dependencies [761d4a2]
- Updated dependencies [dac9384]
- Updated dependencies [65d47e5]
- Updated dependencies [613b239]
- Updated dependencies [35073c1]
- Updated dependencies [70363e7]
- Updated dependencies [4ad7d69]
- Updated dependencies [0b6cc3d]
- Updated dependencies [f447d4f]
- Updated dependencies [4651296]
- Updated dependencies [43fe789]
- Updated dependencies [3d6c270]
- Updated dependencies [2e55472]
- Updated dependencies [4af7814]
- Updated dependencies [e96dd43]
- Updated dependencies [b786a06]
- Updated dependencies [8038359]
- Updated dependencies [6324841]
- Updated dependencies [b60f4ce]
- Updated dependencies [a55f388]
- Updated dependencies [7eefb5c]
- Updated dependencies [1fc2f11]
- Updated dependencies [09ff18a]
- Updated dependencies [8dc5bf7]
- Updated dependencies [fae402b]
- Updated dependencies [0523b77]
- Updated dependencies [55fa1ae]
- Updated dependencies [1eb9149]
- Updated dependencies [d9ea0f3]
- Updated dependencies [a1f74bb]
- Updated dependencies [eddba46]
- Updated dependencies [e28f57f]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [c49b804]
- Updated dependencies [169adcb]
- Updated dependencies [ab6242d]
- Updated dependencies [b6bd84a]
- Updated dependencies [0a22120]
- Updated dependencies [68a8cf2]
- Updated dependencies [5d8bdd8]
- Updated dependencies [044f464]
- Updated dependencies [4b60871]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [09f2686]
- Updated dependencies [a22e2fc]
- Updated dependencies [d4fb951]
- Updated dependencies [a327795]
- Updated dependencies [f5a9460]
- Updated dependencies [08f2dfe]
- Updated dependencies [2d24a4f]
- Updated dependencies [c7961c6]
- Updated dependencies [8a9fd9c]
- Updated dependencies [586409b]
- Updated dependencies [6586652]
- Updated dependencies [aec31c2]
- Updated dependencies [03870f5]
- Updated dependencies [3df3bef]
- Updated dependencies [3c74438]
- Updated dependencies [acfb7a9]
- Updated dependencies [65e9d93]
- Updated dependencies [b2f5dc3]
- Updated dependencies [4b19a21]
- Updated dependencies [0361450]
- Updated dependencies [92fd785]
- Updated dependencies [83ab7a0]
- Updated dependencies [1db5b80]
- Updated dependencies [ba4d60e]
- Updated dependencies [e90137e]
- Updated dependencies [73d4872]
- Updated dependencies [13ca109]
- Updated dependencies [b8b2303]
- Updated dependencies [43bb4fc]
  - digital-tools@2.6.0
  - services-as-software@2.6.0
  - ai-evaluate@3.1.0
  - ai-functions@2.6.0
  - ai-providers@2.6.0
  - ai-workflows@2.6.0
  - business-as-code@2.6.0
  - digital-workers@2.6.0
  - human-in-the-loop@2.6.0
  - autonomous-agents@2.6.0
  - digital-tasks@2.6.0
  - language-models@2.6.0
  - @org.ai/types@2.6.0
  - ai-database@2.6.0
  - digital-products@2.6.0
  - ai-props@2.6.0
  - ai-experiments@2.6.0

## 2.0.2

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [3111c86]
- Updated dependencies [b97d038]
- Updated dependencies [9ba30c2]
- Updated dependencies [eb9ec75]
- Updated dependencies [2d48c58]
- Updated dependencies [b907460]
- Updated dependencies [0f7dd9e]
- Updated dependencies [21a77e7]
- Updated dependencies [bd4697a]
- Updated dependencies [5c4c588]
- Updated dependencies [815a9ce]
- Updated dependencies [aef9570]
- Updated dependencies [fbad990]
- Updated dependencies [db0ede1]
- Updated dependencies [f9a8899]
- Updated dependencies [93803c4]
- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-evaluate@3.0.0
  - ai-functions@2.5.0
  - ai-database@2.5.0
  - ai-experiments@2.5.0
  - ai-props@2.5.0
  - autonomous-agents@2.5.0
  - business-as-code@2.5.0
  - digital-products@2.5.0
  - digital-tasks@2.5.0
  - digital-tools@2.5.0
  - digital-workers@2.5.0
  - human-in-the-loop@2.5.0
  - services-as-software@2.5.0
  - ai-workflows@2.5.0
  - ai-providers@2.5.0
  - language-models@2.5.0

## 2.0.1

### Patch Changes

- Updated dependencies [4d58f5f]
- Updated dependencies [d30c2e8]
  - ai-functions@2.4.0
  - ai-evaluate@2.4.0
  - business-as-code@2.4.0
  - ai-database@2.4.0
  - ai-experiments@2.4.0
  - ai-props@2.4.0
  - autonomous-agents@2.4.0
  - digital-products@2.4.0
  - digital-tasks@2.4.0
  - digital-tools@2.4.0
  - digital-workers@2.4.0
  - human-in-the-loop@2.4.0
  - services-as-software@2.4.0
  - ai-workflows@2.4.0
  - ai-providers@2.4.0
  - language-models@2.4.0

## 2.0.0

### Major Changes

- d02083f: Backfill changeset for ai-primitives 1.0.0 (restructure from `9bf89c4`, 2026-01-28).

  `ai-primitives` was reconceived as the umbrella package re-exporting every AI primitive. The previous `0.1.0` on npm was an unrelated early stub (published 2025-05-06). The umbrella incarnation is a fresh contract and was authored at `1.0.0` deliberately; this changeset documents that intent so the version-bump is traceable.

  BREAKING CHANGES (carried from `9bf89c4`):

  - Removed `ai-core` package (merged into `ai-functions`).
  - `org.ai` is now types-focused (use `ai-primitives` for umbrella).
  - `autonomous-agents` no longer exports duplicate primitives.

  Migration:

  - `import { ... } from 'ai-primitives'` for the full umbrella surface.
  - `import { ... } from 'ai-functions'` for what previously came from `@org.ai/core`.
  - `import type { ... } from 'org.ai'` for shared types.

### Patch Changes

- Updated dependencies [9e2779a]
- Updated dependencies [b7c7c57]
- Updated dependencies [2787830]
- Updated dependencies [c858725]
  - ai-functions@2.3.0
  - ai-database@2.3.0
  - language-models@2.3.0
  - ai-evaluate@2.3.0
  - ai-experiments@2.3.0
  - ai-props@2.3.0
  - autonomous-agents@2.3.0
  - business-as-code@2.3.0
  - digital-products@2.3.0
  - digital-tasks@2.3.0
  - digital-tools@2.3.0
  - digital-workers@2.3.0
  - services-as-software@2.3.0
  - ai-providers@2.3.0
  - ai-workflows@2.3.0
  - human-in-the-loop@2.3.0
