---
"services-as-software": minor
---

Correct the description of `InvokeOpts.budget`. It promised that an invocation fails with `budget-exceeded` above this amount, but nothing enforces it. Do not rely on it to limit cost.
