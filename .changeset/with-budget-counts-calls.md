---
'ai-functions': minor
---

**Breaking:** `withBudget()` counts the calls inside it, as the README says. Until now, `maxTokens` and `maxCost` did nothing without `budgetMiddleware()` or `recordUsage()`, so code that never reached its limit can now throw a `BudgetExceededError`.

- **What counts:** `generateText()`, `generateObject()`, streams, templates, `.map()`, batches and `AgenticLoop`, with the amount that the provider reported if there is one. Embeddings do not count.
- **When it stops:** before each request to a model, also between the steps of a call with tools, once nothing is left. The request that passes the limit still gives its answer.
- **Nothing counts twice** if you also use `budgetMiddleware()` or `recordUsage()` for the same budget.
- **Budgets that run at the same time** no longer count in each other.
- **An outer budget** also gets the usage that passed the limit of an inner one.
- **`AgenticLoop`** takes the name of the model as `modelId` next to `generate`, for its price.

In a Cloudflare Worker, this needs the compatibility flag `nodejs_compat` or `nodejs_als`. Without it, `withBudget()` warns once.
