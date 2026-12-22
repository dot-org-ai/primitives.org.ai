# ai-providers

## 2.6.0

### Minor Changes

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

### Patch Changes

- 64af629: `decide()` returns the chosen option again. It failed on every call with
  "AIPromise properties are read-only".

  `embedText()` and `embedTexts()` work with AI SDK 6, which requires a list of
  warnings from the embedding model.

  Reading several properties of one `AIPromise` at the same time makes one model
  call. Each property used to make its own call and could see a different answer.

- b6bd84a: Release everything the llm.do WebSocket client holds. `LLM.close()` now cancels a reconnect that is waiting and closes a socket that is still connecting. `connect()` rejects when the socket closes before it opens, and an open streaming response fails when the connection ends instead of waiting forever. `LLMConfig.url` is optional and defaults to `wss://llm.do/ws`, as documented.
- Updated dependencies [4ad7d69]
  - language-models@2.6.0

## 2.5.0

### Patch Changes

- language-models@2.5.0

## 2.4.0

### Patch Changes

- language-models@2.4.0

## 2.3.0

### Patch Changes

- Updated dependencies [2787830]
  - language-models@2.3.0

## 2.1.3

### Patch Changes

- Documentation and testing improvements

  - Add deterministic AI testing suite with self-validating patterns
  - Apply StoryBrand narrative to all package READMEs
  - Update TESTING.md with four principles of deterministic AI testing
  - Fix duplicate examples package name conflict

- Updated dependencies
  - language-models@2.1.3

## 2.1.1

### Patch Changes

- language-models@2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0
  - language-models@2.0.3

## 2.0.2

### Patch Changes

- language-models@2.0.2

## 2.0.1

### Patch Changes

- language-models@2.0.1
