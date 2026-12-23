---
'ai-functions': minor
---

The `result` of `.stream()` comes only from the stream that somebody read first, `textStream` or `partialObjectStream`. If you read the other one too, it is a request of its own, and it no longer changes the result:

- Stopping it, or an error in it, rejected `result`, although the first stream finished.
- If the text stream of an object ended first, `result` was its JSON text instead of the object.

**Breaking:** in the callback of `.map()`, `await promise` after `promise.stream()` gives the same kind of value as without a stream. For an object, a list or a boolean, it comes only from `partialObjectStream`, whether that was read first or not. The `textStream` of such a promise gave `{ text: '…' }` instead, also when it was the last one that ended. This means:

- If you read only the `textStream` and then wait for the promise, it makes a second request, for the object. If you do not wait for it, there is no second request.
- If you stopped the `partialObjectStream`, or it failed, the promise rejects, even if the `textStream` got to its end.
- If you stopped the `textStream`, the promise no longer rejects for that. If the `textStream` was read first and failed, the promise rejects, unless the `partialObjectStream` was already on its way.
- For a text, the first of the two streams that gets to its end gives the value.
