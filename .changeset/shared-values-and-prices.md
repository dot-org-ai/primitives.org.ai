---
'ai-functions': minor
---

- A large value that has the same object with a promise in many places gives the error about its size. It filled the memory before.
- `budgetMiddleware({ pricing })` counts with these prices. They were ignored. They come before `customPricing` of the tracker and of the budgets around it, but not before the cost that the provider reports.
- A batch for `claude-opus-4-0` or `claude-sonnet-4-0` without `maxTokens` gets the limit of the model, as `claude-opus-4` does. It was 4096. Budgets know the prices of both. They counted $1 and $3 per million tokens before.
