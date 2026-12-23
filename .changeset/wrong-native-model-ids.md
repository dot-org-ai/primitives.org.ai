---
"language-models": minor
---

Some models had the native ID of another model, so a direct call used and charged the wrong one. `openai/gpt-5-image`, `openai/gpt-5-image-mini`, `openai/o3-mini-high` and `openai/o4-mini-high` were sent to OpenAI as `gpt-5`, `gpt-5-mini`, `o3-mini` and `o4-mini`. They now go through the gateway under their own names. `openai/gpt-3.5-turbo-0613`, `openai/gpt-4o-2024-08-06` and `perplexity/sonar-pro-search` also lose a wrong native ID. For all seven, `resolveWithProvider()` returns no `providerModelId`.
