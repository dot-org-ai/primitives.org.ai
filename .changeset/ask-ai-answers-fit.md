---
'digital-workers': minor
---

**Breaking:** `askAI()` of the worker service (`digital-workers/worker`) throws when the answer of the AI does not fit the `schema`. It returned any JSON. The schema may be in the short form, such as `{ colors: ['Color name'] }`, or a JSON Schema, of which it checks `type`, `properties`, `required`, `items` and `enum`. Other keywords of JSON Schema refuse nothing. When a schema can be read in both forms, such as `{ title: 'Color', description: 'A color' }`, the answer may fit either. An answer in more than 500 levels is refused.
