---
'ai-functions': minor
---

New: `fetch` in the definition of a code function and of `generateAndRunCode()`, and in the new third argument of `define(name, args, { fetch })`, says what the code may reach over the network: `false` for nothing, or a list of hosts. It is stored with the function. The default is the same as before: the code can reach the network, on Node also `localhost`.

When you store a function again, its new definition counts, also after a restart: without `fetch`, the code can reach the network. ai-functions 2.6.0 does not know the stored field and ignores it, so there the code of a function stored with `fetch: false` can reach the network.

A `fetch` that is not `true`, `false`, `null` or a list of hosts is an error when you store the function and when you run it.
