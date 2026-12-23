---
'ai-functions': minor
---

Budgets and `findModelPricing()` know the price of a model of another vendor on Amazon Bedrock in the US, if the `language-models` catalog has the price of Bedrock for it, such as Mistral Large 3, Pixtral Large and Llama 3.1 70B. They used the default price before. Other models there, such as gpt-oss-120b, DeepSeek, Qwen and Gemma, have only the prices of other hosts in the catalog, so set theirs in `customPricing`.
