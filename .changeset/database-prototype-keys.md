---
"ai-database": minor
---

**Behavior change:** every provider, `DatabaseDO` and the event bridge check what they store or send
at any level: records, batches, relation metadata, events, actions, artifacts and stored schemas.
They reject the key `__proto__`, and `constructor` or `prototype` when it holds an object or array.
Before, only a top-level `constructor` was checked. The Durable Object answers 400.

**Action required** if your data has such a field: rename it. A text, number, boolean or null in a
field named `constructor` or `prototype` is fine, and so are the words as values. Records that already
have such a field can still be read and updated, `update()` with the field set to `undefined` removes
it, and a creation that fails still puts such values back.

Cyclic records, and records that refer to one object many times, no longer hang `create()`.
