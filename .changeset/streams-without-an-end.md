---
'ai-functions': minor
---

**Breaking:** a stream that closes before the model said that it is done ends with a `BrokenStreamError`, which has the `text` until then. Before, the part passed as the whole answer, at most with a warning in the console. This holds for `streamText()`, `streamObject()`, `.stream()` with its `result`, and `.map()`.

A provider that says that the answer is done, but not why, works as before. The packages for OpenAI, Google and Bedrock say so even when the connection closed too early, so there you still get only the warning. If you wrote your own model for the AI SDK, its stream must send a `finish` part.
