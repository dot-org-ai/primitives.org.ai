---
'ai-evaluate': patch
---

`createReplSession()` and `quickEval()` refuse an `allowNetwork` that is not a boolean. From plain JavaScript, `0`, `null` or `'false'` left the network open.

`createExecutor()` of `ai-evaluate/codemode` throws when its `evaluate` option is not an object. Each execution failed with `options must be an object`.
