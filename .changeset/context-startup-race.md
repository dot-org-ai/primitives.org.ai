---
'ai-functions': patch
---

`withContext()` keeps concurrent calls apart from the moment the module loads. Before, Node loaded `AsyncLocalStorage` in the background, and calls that ran before it was ready shared one context. A call could then use the model or provider of another.
