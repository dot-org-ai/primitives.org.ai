---
'digital-workers': minor
---

**Breaking:** `askAI()` of the worker service (`digital-workers/worker`) throws when the answer of the AI does not fit the `schema`. It returned any JSON. The schema may be in the short form, such as `{ colors: ['Color name'] }`, or a JSON Schema, of which it checks `type`, `properties`, `required`, `items` and `enum`.
