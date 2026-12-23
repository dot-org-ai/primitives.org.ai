---
'ai-functions': minor
---

`defineFunction()` and `define.code()`, `define.generative()`, `define.agentic()` and `define.human()` derive the types from the schemas. `'Amount (number)'` is a `number` for the handler, for `call()` and in the result, `(integer)` too, and `(boolean)` is a `boolean`. They were all `string`. Schemas of Zod 3 and Zod 4 give their own types.

You can still give the types, now also with a schema of texts: `defineFunction<number, { amount: number }>({ args: { amount: 'Amount (number)' }, … })`.

Where `returnType` has options, such as `'high | low'`, the type of the result is one of them. A handler may return any text there, because TypeScript often knows only that it is a `string`. Nothing checks that it is one of the options.

**Breaking, types only.** This no longer compiles:

- code that gives a text for a `(number)`
- a handler whose result does not fit `returnType`
- a definition from a variable with a type of its own, such as `FunctionDefinition<number, { amount: number }>`, or from the parameter of a generic function. Give both types: `defineFunction<number, { amount: number }>(definition)`.

`InferSimpleSchema` of `ai-functions/schema` is deprecated and now gives the same types as `ValueOfSchema`: a `number` for `(number)`, and the options for `'high | low'`. Use `ValueOfSchema`.
