---
'ai-workflows': minor
---

**Breaking:** `TestWorkflow` no longer has 43 of its test scenarios, such as `audit-persist-test`, `cascade-snapshot-test`, `resume-test` and `sleep-test`. Many of them returned fixed values in place of what happened. An instance with such an ID now gets the default result, `{ value: 42 }`. Workflows that use `DurableStep` do not change.
