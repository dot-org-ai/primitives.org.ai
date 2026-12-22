---
"@org.ai/types": minor
"digital-workers": minor
"digital-tasks": minor
"autonomous-startups": minor
---

Let a worker be `code` or `generative` as well as `agent` or `human`. `WorkerType` in `digital-workers` and `digital-tasks` now derives from `FunctionKind` through the new `WorkerKind` in `@org.ai/types`, which also exports `WorkerKinds` and `isWorkerKind`.

An exhaustive `switch` over `WorkerType` needs two more cases. `Team.aiMembers` now includes generative workers, `Team.codeMembers` is new, and startup validation accepts all four types.
