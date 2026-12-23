---
'ai-functions': minor
---

**Breaking:** `withBudget()` counts the calls inside it, as the README says. Until now, `maxTokens` and `maxCost` did nothing without `budgetMiddleware()` or `recordUsage()`, so code that never reached its limit can now throw a `BudgetExceededError`.

**Remove `recordUsage()` for these calls inside `withBudget()`.** It always counts, so they count twice and the budget stops too early. The first time, there is a warning. Keep it for embeddings and for calls of other libraries.

- **What counts:** `generateText()`, `generateObject()`, streams, templates, `.map()`, batches and `AgenticLoop`, with the amount that the provider reported if there is one. Embeddings do not count.
- **When it stops:** before each request to a model, also between the steps of a call with tools, once nothing is left. The request that passes the limit still gives its answer.
- **With `budgetMiddleware()`** for the same budget, a call still counts once. The same goes for `recordUsage()` inside the `generate` of an `AgenticLoop`.
- **Budgets that run at the same time** no longer count in each other.
- **An outer budget** also gets the usage that passed the limit of an inner one.
- **`AgenticLoop`** takes the name of the model as `modelId` next to `generate`, for its price.

In a Cloudflare Worker, this needs the compatibility flag `nodejs_compat` or `nodejs_als`. Without it, `withBudget()` warns once.
