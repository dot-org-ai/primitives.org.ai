---
'ai-props': minor
---

`generateProps()` keeps props of another model, system prompt or prompt apart in its cache. It looked only at the schema and the context, so a call with another `model`, `system` or `prompt` got the earlier answer.

- **Breaking:** `getPropsSync(schema, context)` finds the props of the configured model and system prompt. For props that `generateProps()` made with its own `model`, `system` or `prompt`, pass these as the third argument, or it throws `Props not in cache`. `getSync()` of the service and its clients takes it too.
- `createCacheKey()` takes `{ model, system, prompt }` as its third argument. Without it, and with the default model, the key is the same as before.
- `metadata.model` of cached props is the model that made them. It was the configured one.
