# autonomous-startups

## 0.3.0

### Minor Changes

- 26116f3: Reopen a long startup history from a snapshot and read only the events after it. `sqliteJournal` stores one every 256 events by default, bound to the exact revision and history digest. Unreadable snapshots fall back to a full replay, and an intact one that contradicts the history refuses to open. Existing journals upgrade on their next open. `verifyOrganization` replays every event and checks the stored snapshots. The franchise entry point now needs a runtime with `node:crypto`.
- f2f48bf: Define applicable obligations, interchangeable agents and exact books. Run scoped orders from a SQLite journal with independent receipts, role handoffs, frozen terms, reconciliation and autonomy measures. Connect the workflow database provider, reject unsafe integer evidence and keep previous digests out of new journal entries.
- 83ab7a0: Declare a versioned operating model with `defineOperations`, propagate verification results through its prerequisites with `evaluateOperations`, and bind the model to one startup's offers and release with `bindStartupOperations`.
- 1db5b80: Let a worker be `code` or `generative` as well as `agent` or `human`. `WorkerType` in `digital-workers` and `digital-tasks` now derives from `FunctionKind` through the new `WorkerKind` in `@org.ai/types`, which also exports `WorkerKinds` and `isWorkerKind`.

  An exhaustive `switch` over `WorkerType` needs two more cases. `Team.aiMembers` now includes generative workers, `Team.codeMembers` is new, and startup validation accepts all four types.

### Patch Changes

- Updated dependencies [8d48d2b]
- Updated dependencies [ab656ef]
- Updated dependencies [cf1a6e4]
- Updated dependencies [d58d6a4]
- Updated dependencies [dac9384]
- Updated dependencies [65d47e5]
- Updated dependencies [cc04d88]
- Updated dependencies [70363e7]
- Updated dependencies [0b6cc3d]
- Updated dependencies [f447d4f]
- Updated dependencies [4651296]
- Updated dependencies [43fe789]
- Updated dependencies [3d6c270]
- Updated dependencies [e96dd43]
- Updated dependencies [eef4ee5]
- Updated dependencies [0523b77]
- Updated dependencies [4878c1e]
- Updated dependencies [de63466]
- Updated dependencies [55fa1ae]
- Updated dependencies [d9ea0f3]
- Updated dependencies [8c0eec4]
- Updated dependencies [e587d24]
- Updated dependencies [02b9c1c]
- Updated dependencies [f9a5c0c]
- Updated dependencies [169adcb]
- Updated dependencies [ab6242d]
- Updated dependencies [044f464]
- Updated dependencies [4b60871]
- Updated dependencies [1ea342e]
- Updated dependencies [f2f48bf]
- Updated dependencies [09f2686]
- Updated dependencies [f5a9460]
- Updated dependencies [08f2dfe]
- Updated dependencies [586409b]
- Updated dependencies [aec31c2]
- Updated dependencies [03870f5]
- Updated dependencies [2444640]
- Updated dependencies [3df3bef]
- Updated dependencies [3c74438]
- Updated dependencies [65e9d93]
- Updated dependencies [b2f5dc3]
- Updated dependencies [4b19a21]
- Updated dependencies [0361450]
- Updated dependencies [92fd785]
- Updated dependencies [83ab7a0]
- Updated dependencies [1db5b80]
- Updated dependencies [e90137e]
- Updated dependencies [b8b2303]
  - digital-tools@2.6.0
  - services-as-software@2.6.0
  - business-as-code@2.6.0
  - digital-workers@2.6.0
  - digital-objects@1.2.0
  - @org.ai/types@2.6.0
  - digital-products@2.6.0
