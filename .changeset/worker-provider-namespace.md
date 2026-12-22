---
"ai-database": minor
---

**Breaking:** `createWorkerProvider()` and `createBasicWorkerProvider()` throw when given a
`namespace`. The option was documented as scoping operations but was ignored, so every provider of a
service read and wrote the same data.

**Action required** if you pass it: remove the option, and open the service for the namespace.
`env.AI_DATABASE.open('name')` refuses any but the configured one. For several tenants, return
`new DatabaseServiceCore({ namespace, authorize })` to each authenticated caller. Records that
different namespaces wrote through one service were stored together, so check for mixed data if you
relied on the option.
