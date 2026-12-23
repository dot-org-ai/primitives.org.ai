---
'ai-functions': minor
'language-models': minor
'services-as-software': minor
---

Budgets count the higher price that some models have for long prompts: Claude Haiku 5.5 above 100,000 tokens, GPT-5.4 and later above 272,000, Grok and Gemini 3.1 Pro above 200,000, and some Qwen models. A `maxCost` counted up to five times too little for such a request, so it now stops earlier.

`ModelPricing` has the new optional field `longPrompts`, which `findModelPricing` fills and `customPricing` accepts. The price depends on the prompt of one request, so call `recordUsage()` once per request and not with a sum.

The cost of an agentic function in `services-as-software` is that of all its model calls. It was that of the last call only.
