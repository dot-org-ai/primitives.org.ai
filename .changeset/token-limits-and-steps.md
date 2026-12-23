---
'ai-functions': minor
---

`maxTokens` and `maxSteps` have an effect. The AI SDK stopped reading both names in version 5, so they were ignored.

- **Breaking: `maxTokens` limits the answer** of `generateObject()`, `generateText()`, `streamObject()`, `streamText()` and everything built on them, also in `.map()`. The thinking of a model counts too, so a value that did no harm until now can cut answers off: raise it or leave it out. `maxOutputTokens`, the name of the AI SDK, works as well.
- **Breaking: an answer that was cut off does not look complete.** `generateObject()`, the streams of `streamObject()` and `.stream()`, `.map()`, and the functions that return only a text throw the new `OutputLimitError`. It has the part of the `text` that there is. For an object, this is the start of its JSON. `generateText()` and `streamText()` give the text with its `finishReason`, as before, and write a warning to the console. An answer of Claude that ended because its context window is full counts as cut off too, if the package of the provider tells.
- **Breaking: a batch result that the provider cut off has the status `failed`**, with an `error` and the reason in `cutOff`. It still has the part of the `result` that there is. This holds for all batch and flex adapters.
- **Breaking: `.map()` throws when a request of a flex or batch run fails**, as it did when it asks immediately. The item was `undefined`. An answer that does not fit, such as an option of `decide` that does not exist, counts as failed too.
- New: an error of `.map()` has the `results` of the other items in their places, because they are paid for. When it asks immediately, these are the items until the failure.
- New: `cutOffReason(result)` tells why a result of `generateText()` was cut off, or gives nothing if it is complete.
- **Breaking: `maxSteps` lets the model go on after a tool call**, up to that many calls of the model. Until now there was one call, so the text was often empty. `usage` of the result is that of the last call; `totalUsage` has the tokens of all calls, so use that for costs. New: `stopWhen`, for another condition; it wins over `maxSteps`.
- New in the types, and passed on as before: `stopSequences`, `providerOptions`, `timeout` and `onStepFinish`.
- **Types:** `headers` and `experimental_telemetry` have the types of the AI SDK. A header can be `undefined`, and the metadata of telemetry can have other values than strings. Code that reads these options may need a check.
- The Google adapter sets no limit of 8192 tokens any more. Without `maxTokens`, the default of the model counts.
- The batch adapter in memory reports no `usage`. It reported 100 and 200 tokens for every item.
