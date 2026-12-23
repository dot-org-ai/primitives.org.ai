---
'ai-functions': minor
'ai-primitives': minor
'services-as-software': minor
---

`BudgetTracker` counts the price in the `language-models` catalog, by ID or alias, for all models. It knew 19 models, and every other one cost $1 per million input tokens and $3 per million output tokens. `deepseek/deepseek-chat`, for example, now costs less, and `sonnet` and `anthropic/claude-opus-4.5` cost more, so a `maxCost` can be reached earlier or later than before. Only a model that nobody knows still costs the old default. `customPricing` comes first, as before.

The new `findModelPricing(model)` returns that price, or `undefined`. The cost estimates of `services-as-software` use it too and do not change.
