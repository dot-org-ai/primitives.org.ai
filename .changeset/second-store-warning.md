---
'ai-database': minor
'digital-objects': minor
---

`setProvider()` warns once in the console when it gets a second store after the first one was used. It sets one store for the whole process, so data of one customer can then go to the store of another. The warning names the safe form: `DB(schema, { provider })`, or `Noun(name, definition, { provider })`.

- A Durable Object that restarts also causes the warning, because its new store looks like another one.
- To replace the store on purpose, such as in a test, call `setProvider(null)` first. This is new in `digital-objects`.
- A second store that is set before the first was used gives no warning, although calls that overlap can mix then too.
