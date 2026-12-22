---
'services-as-software': minor
---

**Cost estimates change:** service cost estimates now use the prices in the `language-models` catalog. They tried to load a file that was never published, so most models were priced as Sonnet. Budgets and `cost-incurred` events that rest on these estimates change with them. In dollars per million input / output tokens:

| Model                | Before      | Now          |
| -------------------- | ----------- | ------------ |
| `opus`               | 15 / 75     | 5 / 25       |
| `sonnet`             | 3 / 15      | 3 / 15       |
| `haiku`              | 0.25 / 1.25 | 1 / 5        |
| `openai/gpt-4o-mini` | 3 / 15      | 0.15 / 0.60  |
| `gemini`             | 3 / 15      | 0.30 / 2.50  |
| `llama`              | 3 / 15      | 0.136 / 0.68 |

A model without a known price still gets Sonnet rates and one warning.
