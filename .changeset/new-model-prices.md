---
'ai-functions': minor
---

Budgets and `findModelPricing` know the prices of the models of December 2026, such as
`claude-opus-5-6`, `claude-haiku-5-5`, `gpt-6.2-sol` and `gemini-4-neon`. A `maxCost` counted $1 and
$3 per million tokens for them before, so it now stops earlier for most of them.
