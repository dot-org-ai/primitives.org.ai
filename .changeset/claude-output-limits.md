---
'ai-providers': minor
'ai-functions': minor
---

Newer Claude models that you call directly, such as `claude-opus-5-6`, get their real output limit without `maxTokens`: 128,000 tokens in place of 4096. `ai-providers` now needs `@ai-sdk/anthropic` 2.0.118 or later in version 2. An older one does not know these models.

That version also leaves out what these models refuse, such as `temperature`, with a warning, and asks them for an object with a schema instead of a forced tool call.
