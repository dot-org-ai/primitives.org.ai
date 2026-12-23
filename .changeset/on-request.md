---
'human-in-the-loop': minor
---

`Human({ onRequest })` calls your function once with each request that `approve()`, `ask()`, `do()`, `decide()` or `review()` stores, so that you can tell the assignee. The function gets a copy, in which only functions and instances of classes are shared with the stored request. If it throws or rejects, the request stays open. The error goes to `console.error`, and is the `cause` of the error if the request times out.
