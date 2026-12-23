---
'ai-functions': minor
'language-models': minor
'services-as-software': minor
---

Budgets and `findModelPricing` assume a price for a part of a model name, and a warning says of which model. `claude-opus` gets the price of the model that `resolve()` finds, and `gpt-6`, for which it finds none, the highest input plus output price of the models that fit. They counted $1 and $3 per million tokens before. The model is in the new optional field `assumedModel` of `ModelPricing`, and `modelsFor()` of `language-models` lists all that a short name can mean.

`deepseek-flash`, the name that DeepSeek uses, counts DeepSeek's price at peak hours: $0.30 and $1.20 per million tokens.

A model is free only by its full ID or with `:free`. `llama-3.3-70b`, which runs a free variant here, counts the price of the paid model, because the name can come from another host. Without a paid model it has no known price.

A model that costs a fixed amount per request and nothing per token, such as `google/lyria-4`, has no known price now. It counted as free; now it gets the default price and the warning.
