---
"ai-props": minor
---

`ai-props/client` now loads in Node and in browsers. It imported `cloudflare:workers` through `ai-props/rpc`, although it only needs `fetch`. Both entry points export the same names as before.
