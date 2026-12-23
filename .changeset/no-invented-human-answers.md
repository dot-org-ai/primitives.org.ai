---
'ai-functions': minor
---

**Breaking:** `ask`, `approve` and `review` no longer return an answer that no person gave. The model could fill in `pending`, `response`, `respondedBy` and `respondedAt`, so an approval could be made up. These functions ask nobody. They now write only the request:

- `pending` is always `true`, and `requestId` comes from this package.
- `text` is the request. `artifacts` has the version for the new option `channel`, such as `emailHtml` for `email`, or all versions if you read `artifacts` from the promise.
- `response`, `respondedBy` and `respondedAt` are never set.

This also holds for streams, `.map()`, batches and single fields of the promise. For a real answer, use `digital-workers` or `human-in-the-loop`. Check your code for `if (await approve(…))`: the result is an object, so that is always true.
