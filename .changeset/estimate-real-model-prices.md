---
'services-as-software': minor
---

**Cost estimates change:** service cost estimates now use the prices in the `language-models` catalog. They tried to load a file that was never published, so most models were priced as Sonnet. `cost-incurred` events that rest on these estimates change with them. In dollars per million input / output tokens:

| Model                | Before      | Now          |
| -------------------- | ----------- | ------------ |
| `opus`               | 15 / 75     | 5 / 25       |
| `sonnet`             | 3 / 15      | 3 / 15       |
| `haiku`              | 0.25 / 1.25 | 1 / 5        |
| `openai/gpt-4o-mini` | 3 / 15      | 0.15 / 0.60  |
| `gemini`             | 3 / 15      | 0.30 / 2.50  |
| `llama`              | 3 / 15      | 0.35 / 1     |

A name may differ in case, use `provider:model`, leave out the provider, write dashes for dots, or end with a release date: `anthropic:opus`, `claude-opus-4.5` and `claude-opus-4-5-20251101` all get the price of Claude Opus 4.5.

A model without a known price still gets Sonnet rates and one warning.
