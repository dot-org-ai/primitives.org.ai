---
'ai-functions': patch
---

`AgenticLoop` with `retryFailedTools: true` and `maxToolRetries: 0` calls a tool once. It never called it, and gave the model a result without a value or an error. `maxToolRetries` still counts all calls of a tool, also the first, and its documentation now says so.
