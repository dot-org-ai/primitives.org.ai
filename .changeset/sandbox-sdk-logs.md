---
'ai-evaluate': patch
---

`$.error()` and `$.warn()` of the sandbox SDK now reach `logs`. They only wrote to the console of the runtime.

When the AI Gateway does not answer, the error says which address was asked. It said only `Network connection lost`. A login in `sdk.aiGatewayUrl` is now an error: it was left out of the request without a word.
