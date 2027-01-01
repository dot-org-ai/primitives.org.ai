---
'digital-tools': minor
'ai-functions': minor
'@org.ai/types': minor
---

If a tool or a provider of the host throws an object that is not an `Error`, `createToolExecutor()`, `wrapTool()` and `communication.notify` say what went wrong instead of `[object Object]`: its message or `error` text, with a short `code` and `status`. No other field is shown, because it can hold a secret. An `Error` without a message no longer gives an empty text.

`@org.ai/types` and `ai-functions` export this as `thrownMessage()`. It leaves out the login of an address in the text, where it can be recognised, and a code or status that the text has already. `@org.ai/types` also exports `thrownError()`, which gives an `Error` for anything that was thrown.
