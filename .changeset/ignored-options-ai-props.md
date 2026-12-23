---
'ai-props': minor
---

`configureAIProps({ cacheTTL })` now sets how long the default cache keeps props. It had no effect: the time was always 5 minutes, or what `configureCache()` set. The last of the two calls counts.

**Breaking:** these options had no effect, and the types no longer have them:

- `loading` and `error` of `createPropsEnhancer()` and `createAsyncPropsProvider()`, which render nothing. Use `fallback`, or catch the error.
- `suspense` and `progressive` of `renderToReadableStream()` and `createAIComponent()`: the stream waits for the whole component.
- `timeout` and `flushImmediate` of the streams with a `chunkSize`: a stream has no time limit, and each chunk goes out as soon as the reader asks for it.
- `strategy` of `configureMDXCache()`, and the type `CacheInvalidationStrategy`. The cache always uses the time, the last use and the tags.
- The types `UseAIPropsOptions` and `UseAIPropsResult`. There is no `useAIProps()`.
