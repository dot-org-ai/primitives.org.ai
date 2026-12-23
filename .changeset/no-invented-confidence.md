---
'digital-workers': minor
---

**Breaking for types:** `confidence` of a decision is optional. When a worker decides, `decide()` returned a confidence of 1 that nobody had given. It is now absent, unless the dispatcher gives one: `WorkerDecideOutput` has the new optional fields `confidence` and `reasoning`.
