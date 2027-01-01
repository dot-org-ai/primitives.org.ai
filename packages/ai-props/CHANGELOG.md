# ai-props

## 2.6.0

### Minor Changes

- df2859e: **Breaking:** a tier of `DurableCascadeExecutor` that uses `ctx.ai` fails when there is no AI binding. It got the text "mock response". A tier that calls `ctx.requestHumanReview()` fails when there is no handler. It got an invented `reviewId` with the status `pending-human`, although nobody was asked. After such a failure the cascade goes on to the next tier, and `run()` throws if none is left. Pass `ai` and `humanReviewHandler` to `run()`, or call `setAi()` and `setHumanReviewHandler()`.
- de7d98b: The `progressive` options of `renderToReadableStream()` and `createAIComponent()` are deprecated, because they have never had an effect.
- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

- 63f8d1e: **If a tier of `DurableCascadeExecutor` should be tried again after a failure, set
  `tierConfig.<tier>.retries`.** To keep about the old number of calls, use:

  ```ts
  tierConfig: {
    generative: { retries: { limit: 5, delay: 10_000, backoff: 'exponential' } },
  }
  ```

  Without it, a tier that fails or times out is now called once, and the cascade goes to the next tier,
  or fails if there is none. Until now Workflows added its own default of 5 retries to each attempt. A
  failing tier was called 6 times, and one with `retries: { limit: 2 }` 18 times, while the result
  reported 1 and 3 attempts. Each of those calls could be a paid model call. `createDurableCascadeStep()`
  changes in the same way.

  `attempts` in the result and in the events is now the number of calls. One exception remains: if
  Workflows itself is interrupted during a call, it can repeat that call without counting it.

- d2dc973: `ai-props/client` now loads in Node and in browsers. It imported `cloudflare:workers` through `ai-props/rpc`, although it only needs `fetch`. Both entry points export the same names as before.
- a0a91d4: `recordStep()` keeps the `actor` and `action` that you give it in the step, so the steps of a cascade show them. It ignored them before.
- 964d999: `encounteredBackpressure` in the stats of `createStreamingRenderer()` tells whether the stream had to wait for its reader. It was always `false`.

### Patch Changes

- 0a22120: **Security fix:** `compileMDX` no longer runs code from the MDX text. It used to pass the first
  `export const NAME = {...}` to `new Function`, so MDX written by a model or a user could run any
  code. Cloudflare Workers block `new Function`, and there the metadata was silently lost.

  - Only `export const metadata` is read, as a data literal, in every runtime. Nested objects,
    comments, trailing commas and template literals without substitutions work.
  - **Behavior change:** `metadata` that is not a data literal, such as `{ date: new Date() }`, now
    rejects with an error that gives the line and column. The key `__proto__` also rejects.
  - A `metadata` export that spans several lines no longer leaves text in the output.
  - `throw new Error` is rejected only inside an MDX expression. Prose, code samples and strings that
    contain those words now compile.
  - The key `__proto__` in frontmatter, in component attributes, or in a schema or props sent over RPC
    now rejects. It used to replace the prototype of the result, so `frontmatter.admin` could read a
    value that the page never set. `constructor` and `prototype` stay ordinary keys.
  - `compileMDX` removes whole `import` and `export` statements, however many lines they take. Before,
    only the first line went and the rest leaked into the output. Lines of prose and code samples that
    begin with `import` or `export` are now kept.

- 68a8cf2: `streamMDXWithProps` from `ai-props/streaming` no longer hangs. With `chunkSize`, `highWaterMark` or
  `onProgress` set, the stream stalled when a line of the output did not fill a chunk.
- Updated dependencies [64af629]
- Updated dependencies [0877fd9]
- Updated dependencies [2a8ca34]
- Updated dependencies [cfed433]
- Updated dependencies [35073c1]
- Updated dependencies [7fcde2f]
- Updated dependencies [e5cb12d]
- Updated dependencies [e3d7b90]
- Updated dependencies [4ad7d69]
- Updated dependencies [7e2f778]
- Updated dependencies [b786a06]
- Updated dependencies [9ad0290]
- Updated dependencies [5eb3335]
- Updated dependencies [2d75655]
- Updated dependencies [af0e825]
- Updated dependencies [ad9b848]
- Updated dependencies [c770190]
- Updated dependencies [b6bd84a]
- Updated dependencies [6865a56]
- Updated dependencies [aeb7af9]
- Updated dependencies [229613c]
- Updated dependencies [34dfc81]
- Updated dependencies [761e422]
- Updated dependencies [9c24bfc]
- Updated dependencies [ce597e1]
- Updated dependencies [dd7db83]
- Updated dependencies [1ea342e]
- Updated dependencies [42f1346]
- Updated dependencies [0668de3]
- Updated dependencies [4c44614]
- Updated dependencies [a1febeb]
- Updated dependencies [98bfc10]
- Updated dependencies [9da2177]
- Updated dependencies [45cd3a0]
- Updated dependencies [07f4749]
- Updated dependencies [60c88dc]
- Updated dependencies [c965add]
- Updated dependencies [0abd67f]
- Updated dependencies [d6de626]
  - ai-functions@2.6.0
  - ai-providers@2.6.0
  - language-models@2.6.0

## 2.5.0

### Patch Changes

- Updated dependencies [d574ed8]
- Updated dependencies [b2c1c83]
  - ai-functions@2.5.0
  - ai-providers@2.5.0
  - language-models@2.5.0

## 2.4.0

### Patch Changes

- Updated dependencies [4d58f5f]
  - ai-functions@2.4.0
  - ai-providers@2.4.0
  - language-models@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [9e2779a]
- Updated dependencies [2787830]
  - ai-functions@2.3.0
  - language-models@2.3.0
  - ai-providers@2.3.0

## 2.1.3

### Patch Changes

- Documentation and testing improvements

  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

- Updated dependencies
  - ai-functions@2.1.3

## 2.1.1

### Patch Changes

- Updated dependencies [6beb531]
  - ai-functions@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - ai-functions@2.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.2

## 2.0.1

### Patch Changes

- Updated dependencies
  - ai-functions@2.0.1
