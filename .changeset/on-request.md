---
'human-in-the-loop': minor
---

`Human({ onRequest })` calls your function once with each request that `approve()`, `ask()`, `do()`, `decide()` or `review()` stores, so that you can tell the assignee. If it throws or rejects, the request stays open. The error goes to `console.error`, and is the `cause` of the error if the request times out.
