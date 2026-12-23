---
'ai-functions': patch
---

The `result` of `.stream()` comes only from the stream that somebody read first, `textStream` or `partialObjectStream`. If you read the other one too, it is a request of its own, and it no longer changes the result:

- Stopping it, or an error in it, rejected `result`, although the first stream finished.
- If the text stream of an object ended first, `result` was its JSON text instead of the object. In the callback of `.map()`, the promise itself could get that text too.
