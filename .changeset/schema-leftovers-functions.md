---
'ai-functions': minor
---

A list of several texts in the short form of a schema, such as `{ tags: ['a', 'b'] }`, is a list of texts, as with one text. Before, it became an object with the keys `0` and `1`. This counts for `schema()` and for the `args` of a function.

A field with the name `__proto__` is in the `properties` of `asTool().parameters`. Before, it was only in `required`.
