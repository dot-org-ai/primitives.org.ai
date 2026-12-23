---
"ai-functions": minor
"ai-providers": minor
"ai-evaluate": minor
"ai-tests": minor
---

Declarations now type-check for users who turn `skipLibCheck` off.

- `getDefaultEmbeddingModel()` in `ai-functions` returns the model object of `ai` 6, whose `EmbeddingModel` type takes no type argument. `.modelId` still works on it.
- `ai-functions` and `ai-providers` install `@types/json-schema`, which the declarations of the AI SDK need. `ai-tests` installs `@types/chai`.
- `ai-evaluate` describes the bundler with its own types, so its main entry point no longer needs the global types of Cloudflare Workers. `CreateWorker` now names only the options that `ai-evaluate` passes and the results that it reads. A function written for the full types of `@cloudflare/worker-bundler` still fits.
