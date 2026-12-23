---
'ai-functions': minor
---

**Breaking:** a stream that breaks off ends with an error. When the provider refused the request, or sent an error in the middle, the stream just ended, and `.stream()` gave the part until then as its complete `result`.

- `textStream` of `streamText()`, `partialObjectStream` of `streamObject()`, and all streams and the `result` of `.stream()` throw the new `BrokenStreamError`. It has the `text` until then (for an object, the start of its JSON), the `cause`, and the HTTP `status` if there is one. A lost connection threw the plain error before.
- A stream that closes early but without an error cannot be told from a complete one. If the provider gave no reason for the end, a warning goes to the console.
- The time limit of `timeout` counts as such an error.
- A stream that you abort with `abortSignal` still ends without an error, and `.stream()` gives what there is.
- `fullStream`, the other fields and the methods of the result of `streamText()` are as before.
