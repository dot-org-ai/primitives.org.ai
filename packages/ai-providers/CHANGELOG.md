# ai-providers

## 2.6.0

### Minor Changes

- **Security, Breaking:** the name of a model can no longer change the address of a request. Google, Bedrock and
  Cloudflare get the name in the address, so for them a name with `.` or `..` as a part, a control character, or one
  of `\`, `?`, `#` and `%` is refused before any request. OpenAI, Anthropic and OpenRouter get it only in the body, so
  a server of your own can still have names such as `./models/llama`.

  Before, the token of the gateway, `CLOUDFLARE_API_TOKEN` or the key of Google could go to another address. Update if
  others can choose the model in your app. If they could before, also replace these keys.

- c770190: Declarations now type-check for users who turn `skipLibCheck` off.

  - `getDefaultEmbeddingModel()` in `ai-functions` returns the model object of `ai` 6, whose `EmbeddingModel` type takes no type argument. `.modelId` still works on it.
  - `ai-functions` and `ai-providers` install `@types/json-schema`, which the declarations of the AI SDK need. `ai-tests` installs `@types/chai`.
  - `ai-evaluate` describes the bundler with its own types, so its main entry point no longer needs the global types of Cloudflare Workers. `CreateWorker` now names only the options that `ai-evaluate` passes and the results that it reads. A function written for the full types of `@cloudflare/worker-bundler` still fits.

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
- Updated dependencies [af0e825]
- Updated dependencies [ad9b848]
- Updated dependencies [6865a56]
- Updated dependencies [761e422]
- Updated dependencies [98bfc10]
- Updated dependencies [d6de626]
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
