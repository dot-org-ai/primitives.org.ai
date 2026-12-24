---
'language-models': minor
'ai-functions': minor
'ai-providers': minor
---

**Breaking:** 13 aliases give another model, because OpenRouter no longer has the one that they gave. So they answer differently, and most cost more or less than before. For one certain model, use its full ID.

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

`findModelPricing()` and budgets give an alias the price of its new model. For the price of an old one, use its full ID, such as `openai/o1`. `surcharge()` counts an alias as the model that it gives, so `gpt` no longer has the 10% for a region, which GPT-4o does not cost.
