---
'language-models': minor
'ai-functions': minor
'ai-providers': minor
'services-as-software': minor
---

**Breaking:** 13 aliases give another model, because OpenRouter no longer has the one that they gave. So they answer differently, and most cost more or less than before. For one certain model, use its full ID.

Only a bare alias changes. A name with the provider, such as `openai:o1`, a model object such as `openai('o1')`, and the `model` of a batch go to the provider as they are. They still ask for the old model, which OpenAI has shut down.

| Alias                             | Model before                   | Model now                       | Input before → now | Output before → now |
| --------------------------------- | ------------------------------ | ------------------------------- | ------------------ | ------------------- |
| `o1`                              | `openai/o1`                    | `openai/gpt-6.2-sol`            | $15 → $2           | $60 → $10           |
| `o3`                              | `openai/o3`                    | `openai/gpt-6.2-sol`            | $2 → $2            | $8 → $10            |
| `o3-mini`                         | `openai/o3-mini`               | `openai/gpt-6.1-terra`          | $1.10 → $1         | $4.40 → $5          |
| `o4-mini`                         | `openai/o4-mini`               | `openai/gpt-6.1-terra`          | $1.10 → $1         | $4.40 → $5          |
| `gemini`, `flash`, `gemini-flash` | `google/gemini-2.5-flash`      | `google/gemini-3.5-flash-lite`  | $0.30 → $0.30      | $2.50 → $2.50       |
| `gemini-pro`                      | `google/gemini-2.5-pro`        | `google/gemini-4-carbon`        | $1.25 → $4         | $10 → $20           |
| `r1`                              | `deepseek/deepseek-r1`         | `deepseek/deepseek-v4-pro-0813` | $0.30 → $0.66      | $1.20 → $1.98       |
| `mistral`                         | `mistralai/mistral-large-2411` | `mistralai/mistral-large-4-0`   | $2 → $0.70         | $6 → $2.10          |
| `codestral`                       | `mistralai/codestral-2501`     | `mistralai/mistral-large-4-0`   | $0.30 → $0.70      | $0.90 → $2.10       |
| `qwen`                            | `qwen/qwen3-235b-a22b`         | `qwen/qwen3-235b-a22b-2507`     | $0.18 → $0.14      | $0.54 → $0.80       |
| `grok`                            | `x-ai/grok-3`                  | `x-ai/grok-4.7`                 | $3 → $2            | $15 → $6            |

The prices are for a million tokens. That of `r1` is twice as high from 01:00 to 04:00 and from 06:00 to 10:00 UTC on weekdays, and budgets do not count that. `o1`, `o3`, `o3-mini` and `o4-mini` cost more for prompts above 272,000 tokens, and `grok` for those from 200,000 tokens on. `mistral`, `codestral` and `grok` now think before they answer, and those tokens count as output. `qwen` no longer does.

**Breaking:** the last model of the fallback chains of `policyFor()`, such as that of `sonnet`, is `google/gemini-4-carbon` ($4 and $20) in place of `google/gemini-2.5-pro` ($1.25 and $10).

`findModelPricing('o1')` and budgets give a bare alias the price of its new model, and `openai/o1` or `openai:o1` that of the old one. A budget counts a model that was asked for under its own name at its own price: `openai:o1`, a model object and a batch with `model: 'o1'` cost $15 and $60. `customPricing` still comes first. If you record such a call yourself, give `recordUsage()` the new field `provider` too: `{ model: model.modelId, provider: model.provider }`. For `findModelPricing()`, the new `catalogName(model.modelId, model.provider)` gives the name to ask for. Budgets now also give `sonar` from `@ai-sdk/perplexity` the price of Sonar, not of Sonar Pro.

`surcharge()` counts an alias as the model that it gives, so `gpt` and `openai:gpt` no longer have the 10% for a region, which GPT-4o does not cost.

The fallback chains of `policyFor()` leave out models that OpenRouter no longer has, and for a text model those that give images or sound. So `gpt` tries `openai/gpt-5.1-codex` in place of `openai/gpt-5.1-chat`, at the same price.
