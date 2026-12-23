---
'ai-functions': minor
---

More model names have their real price in `findModelPricing()` and in budgets, which counted $1/$3 per million tokens for them: the IDs that OpenAI and Anthropic themselves use (`gpt-5-chat-latest`), variants without a provider (`gpt-4o:extended`), `-latest` after a Claude version, `gpt-4-0613`, and the Bedrock IDs of Claude and Nova. A `maxCost` can therefore stop such requests earlier than before.

`BudgetTracker` warns once for each model whose price is unknown, because it counts the default price for it.
