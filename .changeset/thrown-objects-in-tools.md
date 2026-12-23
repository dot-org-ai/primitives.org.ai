---
'digital-tools': minor
'ai-functions': minor
'@org.ai/types': minor
---

If a tool or a provider of the host throws an object that is not an `Error`, `createToolExecutor()`, `wrapTool()` and `communication.notify` say what went wrong instead of `[object Object]`: its message or `error` text, with a short `code` and `status`. No other field is shown, because it can hold a secret. An `Error` without a message no longer gives an empty text.

`@org.ai/types` and `ai-functions` export this as `thrownMessage()`.
