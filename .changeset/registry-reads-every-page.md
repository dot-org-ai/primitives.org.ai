---
"ai-functions": minor
---

The function registry on digital-objects now works with more than 100 records. `clearAsync()` and `clear()` remove every stored function, `listAsync()` names every function, and `getCallHistory()` returns every call. Before, each stopped after the first 100 (of each kind of function). `clearAsync()` also rejects when the provider does not delete a function.
