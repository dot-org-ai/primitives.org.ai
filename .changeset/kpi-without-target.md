---
"autonomous-agents": minor
---

Allow a `kpi` without a target or unit. Its `getProgress()` returns `null` instead of 0, so the return type is now `number | null`.
