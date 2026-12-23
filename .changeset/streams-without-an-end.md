---
'ai-functions': minor
---

**Breaking:** a stream that closes before the model said that it is done ends with a `BrokenStreamError`, which has the `text` until then. Before, the part passed as the whole answer, at most with a warning in the console. This holds for `streamText()`, `streamObject()`, `.stream()` with its `result`, and `.map()`.

The packages for OpenAI, Google and Bedrock say that the answer is done even when the connection closed too early. For them, what the provider sent counts: its last part has a reason, or for OpenAI at least the usage. A server in the form of OpenAI that sends neither gets this error for each stream.

Another provider that says that the answer is done, but not why, works as before, with a warning. If you wrote your own model for the AI SDK, its stream must send a `finish` part.

Your own middleware on a model now sees `includeRawChunks: true` and `raw` parts with content, so one that logs every part logs more.
