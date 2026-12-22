---
"digital-objects": minor
"digital-products": minor
"digital-tools": minor
"services-as-software": minor
---

Add nouns, products, tools, providers and verifiers to one `$` instead of the whole process: `$.extend(nouns([...]))`, `products([...])`, `tools([...])`, `providers([...])` and `verifiers([...])`. Each adds a read-only set of the same name to the new `$`. The existing `register*` functions and shared registries work as before.

`createToolExecutor`, `executeTool` and `listMCPTools` accept a set of tools such as `$.tools`, and `service.verify()` accepts `verifiers`. Given a set, they use nothing else.

Also new: `defineNoun` builds a noun schema without registering it, `builtinProviders` and the category arrays list the built-in providers, and `digital-products` exports `createRegistry`.
