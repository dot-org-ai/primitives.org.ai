---
"ai-database": minor
---

**Behavior change:** every provider and `DatabaseDO` reject the keys `__proto__`, `constructor` and
`prototype` at any level of what they store: records, batches, relation metadata, events, actions,
artifacts, stored schemas and published events. Only a top-level `constructor` that held an object was refused. The
Durable Object answers 400.

**Action required** if your data has a field with one of these names: rename it, for example to
`constructorName`. The words are fine as values. Records that already have such a field can still be
read and updated, and `update()` with the field set to `undefined` removes it.

Cyclic records, and records that refer to one object many times, no longer hang `create()`.
