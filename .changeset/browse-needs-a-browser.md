---
'digital-workers': minor
---

**Breaking:** `browse()` and its helpers, such as `browse.extract()` and `browse.screenshot()`, now throw. They gave a language model no browser, so the page, the data and the clicks in the result were invented, and reported as a success. Use a browser library, or `do(worker, task)` with a worker that has a browser. The types stay.
