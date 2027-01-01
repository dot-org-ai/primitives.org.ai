---
'ai-functions': minor
---

Every reader of the same `textStream`, or of the same `partialObjectStream`, gets the whole stream from the start, from one request, or an error. A reader that came while the stream was read for its `result` or for another reader could end at once, with a part of the text or none, and without an error.

- **Breaking:** if one reader stops, for example with `break`, the stream goes on for the others and for a `result` that somebody waits for. It ended for all of them. To stop it at once, use the `abortSignal`: outside `.map()`, all readers then end with what there was, without an error. In `.map()`, the result of the map does not count as a reader, so an item whose callback stops a stream that the result needs still fails.
- **Breaking:** if all readers stopped before the end, a later reader gets what there was and then the error "The stream was stopped before the end of the answer". It got the part without an error. The `result` already had this error.
- The `result` no longer waits forever if a reader took some parts and then stayed where it was.
