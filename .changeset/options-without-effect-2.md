---
'ai-functions': minor
'ai-props': minor
'autonomous-agents': minor
---

**Breaking, types only:** options that never had an effect are gone from the types:

- `mode` of `generateObject()`, `streamObject()` and `AI()`: the provider chooses how it makes an object.
- `mode` of the options of the functions, of `configure()` and of `withContext()`: `mode: 'background'` ran the call as always.
- `stop` and `functions` of `AIGenerateOptions`.
- `config` of `AIPropsProvider`, which is deprecated: it only gives its children. Use `configureAIProps()`.
- `accountId` of `createAIGatewayConfig()`, which was required but never read.

`maxTokens` of `AIGenerateOptions` now reaches the model in `ask`, `do`, `decide` and `generate` of autonomous-agents. It was ignored.
