---
'ai-functions': minor
---

**Breaking:** ``await lists`…` `` gives the lists, such as `{ pros: […], cons: […] }`, also when you read no field of it. It gave `{ categories, data }`, with the lists as a JSON text in `data`. This holds for `.stream()` and `.map()` too. If the model gives no lists, it throws as `generate('lists', …)` does. If you parse `data` yourself, use the result instead.

**Breaking:** ``await research`…` `` gives `{ summary, findings, sources }`, as its type says. It gave `{ result }` when you read no field of it.
