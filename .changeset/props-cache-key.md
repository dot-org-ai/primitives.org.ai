---
'ai-props': minor
---

`generateProps()` keeps props that belong to different calls apart in its cache. The props of one user could go to another:

- The key was a hash of 32 bits, which is the same for many short texts, such as `{ user: 'Aa' }` and `{ user: 'BB' }`. It is now the whole text of the schema, the context and the rest. This also holds for `createMDXPropsGenerator()` and `parseMDX()`.
- Two dates, `Map`s, `Set`s or Zod schemas had the same key. Now they do not. A function, a Zod schema and an object that shows no fields are only equal to themselves: make them once, or each call generates new props.
- A call with another `model`, `system` or `prompt` got the earlier answer, because the key had only the schema and the context.

What changes for your code:

- **Breaking:** `getPropsSync(schema, context)` finds the props of the configured model and system prompt. For props that `generateProps()` made with its own `model`, `system` or `prompt`, pass these as the third argument, or it throws `Props not in cache`. `getSync()` of the service and its clients takes it too.
- **Breaking:** the keys of `createCacheKey()` are new, longer, and have the context in plain text. It takes `{ model, system, prompt }` as its third argument.
- **Breaking:** a cache in memory keeps at most 1000 props. A new entry removes those that expired, and the oldest one over the limit. It grew without a limit. Set another one with `configureCache(ttl, maxSize)` or `new MemoryPropsCache(ttl, maxSize)`. `getPropsSync()` throws for props that were removed.
- **Breaking:** `getCacheKey()` of `createAIGatewayConfig()` has the whole input. It had the first 100 characters, which are the same for two users with the same instructions.
- `metadata.model` of cached props is the model that made them. It was the configured one.
