---
'ai-functions': minor
---

**Breaking:** `withContext({ budget }, fn)` limits the calls inside it, as `withBudget()` does. Until now, `budget` had no effect, so code that never reached its limit can now throw a `BudgetExceededError`. Each `withContext()` with a `budget` has a budget of its own, which counts in the one around it too. `budget` also takes `onAlert`. With `budget`, a template that `fn` returns without `await` comes back as a plain promise, so it has no `.map()` or `.stream()`: use those inside `fn`.

`budget` in `configure()` still has no effect. It is deprecated and warns once: a budget for the life of the process would stop all calls until a restart. Use `withBudget()`, or `withContext()` with a budget.
