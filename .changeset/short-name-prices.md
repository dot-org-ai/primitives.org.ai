---
'ai-functions': minor
---

Budgets and `findModelPricing` know the price of a short name such as `gpt-6` or `claude-opus`: that of the model that `resolve()` of `language-models` finds for it. They counted $1 and $3 per million tokens before, with a warning.

A model that costs a fixed amount per request and nothing per token, such as `google/lyria-4`, has no known price now. It counted as free; now it gets the default price and the warning.
