---
'ai-functions': minor
---

More results have the types of their schemas:

- `generateObject()`, `streamObject()` and the functions of `AI()` give a `number` for `(number)` and `(integer)`, a `boolean` for `(boolean)`, and `'low' | 'high'` for `'low | high'`. The type of `object` was the schema itself, so for Zod it did not fit the value at all. `AI()` gave `string`, and `unknown` for lists of objects.
- `` await ai`…` `` is an object, so `` const { result } = await ai`…` `` compiles. It was `unknown`.
- `` ai`…`.user.email `` compiles. Only the first level did.

**Breaking, types only:** code that relied on the wrong types no longer compiles, such as `` (await ai`…`) as string ``. That value is an object: use `write` for a text.
