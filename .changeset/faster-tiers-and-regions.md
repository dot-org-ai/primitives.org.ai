---
'ai-functions': minor
'ai-providers': minor
'services-as-software': minor
---

Budgets and the costs of `services-as-software` now count what a provider charges above the list price for a faster tier or a region. They counted the list price, so a budget could stop too late.

- **Fast mode of Claude** counts at twice the price, and that of OpenAI (`fast`, `priority`, `ultrafast`) at the price in its list. The answer tells it, or else the request, such as for a stream that breaks off.
- **`inference_geo: 'us'`** of Claude counts at 1.1 times the price, also in a batch.
- **The regional addresses of OpenAI**, such as `eu.api.openai.com` in the settings of `ai-providers`, count at 1.1 times the price for models from March 5, 2026 on.

A price in `customPricing` counts as it is. `cacheTokens()` also returns `serviceTier` and `isRegional` if they raise the price, and `recordUsage()` takes them. The README lists the cases we know that a budget still cannot see. `surcharge()` gives the factor for a cost that you calculate yourself.
