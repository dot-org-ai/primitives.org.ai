---
'ai-functions': minor
---

**Breaking:** `withBudget()` counts the calls inside it, as the README says. Until now, `maxTokens` and `maxCost` did nothing without `budgetMiddleware()` or `recordUsage()`, so code that never reached its limit can now throw a `BudgetExceededError`.

**Remove `recordUsage()` for these calls inside `withBudget()`.** It always counts, so they count twice and the budget stops too early. The first time, there is a warning. Keep it for embeddings and for calls of other libraries.

- **What counts:** `generateText()`, `generateObject()`, streams, templates, `.map()`, batches and `AgenticLoop`, with the amount that the provider reported if there is one. Embeddings do not count.
- **In `.map()`**, the `BudgetExceededError` has the `results` that there are, also when a map in it or the callback itself asked.
- **Missing token counts:** a number that is missing, negative or not finite counts as 0. An answer of a batch or an `AgenticLoop` step without any count gets an estimate.
- **When it stops:** before each request to a model, also between the steps of a call with tools, once nothing is left. The request that passes the limit still gives its answer.
- **With `budgetMiddleware()`** for the same budget, a call still counts once. The same goes for calls and `recordUsage()` inside the `generate` of an `AgenticLoop`, whose `usage` is for the whole step.
- **Budgets that run at the same time** no longer count in each other.
- **An outer budget** also gets the usage that passed the limit of an inner one.
- **`AgenticLoop`** takes the name of the model as `modelId` next to `generate`, for its price.

In a runtime without `AsyncLocalStorage`, `withBudget()` warns once and counts only what you record.
