---
'digital-workers': minor
---

**Breaking:** `askAI()` of the worker service (`digital-workers/worker`) throws when the answer of the AI does not fit the `schema`. It returned any JSON. The schema may be in the short form, such as `{ colors: ['Color name'] }`, or a JSON Schema, of which it checks `type`, `properties`, `required`, `items`, `enum` and `const`. Other keywords of JSON Schema refuse nothing. When a schema can be read in both forms, such as `{ type: 'string', title: 'The title' }`, the answer may fit either. `{ title: 'Color', description: 'A color' }` is the short form with two fields, because nothing in it is a sign of JSON Schema, such as a `type`. An answer in more than 500 levels is refused.
