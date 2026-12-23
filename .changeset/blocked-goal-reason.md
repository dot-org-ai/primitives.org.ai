---
'autonomous-agents': minor
---

`markBlocked(goalId, reason)` of `Goals()` keeps the reason in the new field `blockedReason` of the goal. It used to drop it. The field goes away when the goal is no longer blocked.
