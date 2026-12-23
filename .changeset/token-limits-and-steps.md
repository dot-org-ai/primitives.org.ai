---
'ai-functions': minor
---

`maxTokens` and `maxSteps` have an effect. The AI SDK stopped reading both names in version 5, so they were ignored.

- **Breaking: `maxTokens` limits the answer** of `generateObject()`, `generateText()`, `streamObject()`, `streamText()` and everything built on them. The thinking of a model counts too, so a value that did no harm until now can cut answers off: raise it or leave it out. `maxOutputTokens`, the name of the AI SDK, works as well.
- **Breaking: an answer that was cut off does not look complete.** `generateObject()`, the streams of `streamObject()` and `.stream()`, and the functions that return only a text throw the new `OutputLimitError`, which has the part of the text that there is. `generateText()` and `streamText()` give the text with `finishReason: 'length'`, as before, and write a warning to the console.
- **Breaking: a batch result that the provider cut off has the status `failed`**, with an `error`. It still has the part of the `result` that there is. This holds for all batch and flex adapters.
- **Breaking: `maxSteps` lets the model go on after a tool call**, up to that many calls of the model. Until now there was one call, so the text was often empty. New: `stopWhen`, for another condition; it wins over `maxSteps`.
- New in the types, and passed on as before: `stopSequences`, `providerOptions`, `timeout` and `onStepFinish`.
- The Google adapter sets no limit of 8192 tokens any more. Without `maxTokens`, the limit is that of the model.
- The batch adapter in memory reports no `usage`. It reported 100 and 200 tokens for every item.
