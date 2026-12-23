---
'ai-workflows': minor
---

`TestWorkflow` no longer has the scenarios that returned fixed values, such as `audit-persist-test`, `cascade-snapshot-test` and `resume-test`. An instance with such an ID gets the default result. Workflows that use `DurableStep` do not change.
