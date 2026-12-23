---
'ai-functions': minor
---

`defineFunction()` and `define.code()`, `define.generative()`, `define.agentic()` and `define.human()` derive the types from the schemas. `'Amount (number)'` is a `number` for the handler, for `call()` and in the result, `(integer)` too, and `(boolean)` is a `boolean`. They were all `string`. Zod schemas give their own types.

You can still give the types, now also with a schema of texts: `defineFunction<number, { amount: number }>({ args: { amount: 'Amount (number)' }, … })`.

**Breaking, types only:** code that gave a text for a `(number)` no longer compiles. Neither does a handler whose result does not fit `returnType`.
