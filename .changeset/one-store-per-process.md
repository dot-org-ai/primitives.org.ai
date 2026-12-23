---
'ai-database': patch
'digital-objects': patch
---

Documentation: `setProvider()` sets one store for the whole process, and the last call wins. If you call it for each request, or in the constructor of a Durable Object as the README of `ai-database` showed, records can go to the store of another customer. Pass the store to `DB(schema, { provider })` or `Noun(name, definition, { provider })` instead. `setProviderFactory()` does not separate customers either, because it gets no context. Nothing changes in what these functions do.
