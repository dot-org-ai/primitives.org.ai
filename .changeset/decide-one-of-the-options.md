---
'digital-workers': minor
---

**Breaking:** `decide()` and `$.decide` throw when the AI or a worker chooses something that is not one of the options, and no `Worker.decided` event follows. They returned whatever came back. The AI now gives the number of an option, so `choice` is the value that you passed, also for an object. Before, an object came back as text. A worker may answer with a copy of an option or its JSON text. `alternatives` leaves out what was not offered.

`decide()` of the worker service (`digital-workers/worker`) has the same rule: it accepts only a whole number inside the list, and numbers the options in the prompt as it asks for them, from 0.
