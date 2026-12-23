---
'digital-workers': minor
---

**Breaking:** `decide()` throws when a worker answers with a copy that fits several options with other data. It returned the first. A copy loses some data, so `{ s: new Set([1]) }` and `{ s: new Set([2]) }`, `null` and `NaN`, or a `Date` and its text look the same. The option itself, if it is an object, is always accepted. Also, `null`, a number or a boolean no longer selects the option with that text, such as `'null'`.
