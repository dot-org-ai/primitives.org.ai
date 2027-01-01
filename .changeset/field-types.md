---
'ai-functions': minor
---

What the docs show now also passes the TypeScript compiler. It had errors before, although it ran:

- `` const { title, tags } = ai`…` ``: the promises of `ai` and `lists` have a field for each name. A field of `ai` has the type `any`, because only the model knows it, and one of `lists` is a `string[]`. The new types are `AIPromiseWithFields` and `FieldsFunction`.
- `aiProxy.planTrip({ … })`: the functions of the proxy can be called.
