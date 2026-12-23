---
'human-in-the-loop': minor
---

**Breaking:** `FallbackChain.executeWithFallback()` needs a function `ask`, and throws without it. It asked nobody: it reported the first handler that could handle the context as if that person had answered.

`ask(handler, { requestId, context })` asks the person and returns the answer, which is now in `response`. When it throws, or takes longer than the `timeout` of the handler, the next one is asked. `canHandle` is called when it is the turn of a handler. If it throws, that handler is skipped and the error goes to `console.error`. `escalationPath` has only those who were asked. The option `simulateTimeout` is gone, and `addHandler()` throws for a negative `timeout` or `NaN`, as `executeWithFallback()` does for `maxEscalations`.
