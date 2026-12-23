---
'ai-functions': minor
---

New: `fetch` in the definition of a code function and of `generateAndRunCode()` says what the code may reach over the network: `false` for nothing, or a list of hosts. It is stored with the function. The default is the same as before: the code can reach the network, on Node also `localhost`.
