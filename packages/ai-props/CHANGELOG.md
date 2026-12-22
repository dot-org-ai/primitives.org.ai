# ai-props

## 2.6.0

### Minor Changes

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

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
- Updated dependencies [2a8ca34]
- Updated dependencies [35073c1]
- Updated dependencies [4ad7d69]
- Updated dependencies [b786a06]
- Updated dependencies [b6bd84a]
- Updated dependencies [1ea342e]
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
