---
'digital-workers': minor
---

**Breaking:** `approve.any()` returns `pending` when one person refused and another has the request and can still approve. It returned the refusal. If the others could not be reached, the refusal stands, and `notes` name them with the reason. An answer by default (`byDefault`) counts only when nobody gave a real one and nobody can still answer.

`approve.all()` returns the `pending` of a request that was sent, if there is one, and its `notes` name who could not be reached. It counted them as pending.
