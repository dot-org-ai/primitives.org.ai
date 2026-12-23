---
'ai-props': minor
---

**Breaking:** `config` of `AI()`, `createPropsEnhancer()`, `createPropsTransformer()` and the other wrappers has the type `AIComponentConfig`, with only `model` and `system`. `cache`, `cacheTTL` and `generate` had no effect there: set them with `configureAIProps()`. Only the types change.
