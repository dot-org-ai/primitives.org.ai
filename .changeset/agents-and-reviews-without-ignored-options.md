---
'autonomous-agents': minor
'human-in-the-loop': minor
---

**Breaking:** two options that had no effect are no longer in the types. Remove them.

- `team` in the config of an agent (`autonomous-agents`). Put what the agent has to know about its team into `system`.
- `overridesOnly` of `getComplianceReport()` (`human-in-the-loop`). The list in the report never had other decisions than overrides.
