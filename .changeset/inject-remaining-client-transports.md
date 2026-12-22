---
"ai-database": minor
"autonomous-agents": minor
"digital-products": minor
"digital-tasks": minor
"digital-workers": minor
"human-in-the-loop": minor
---

Use `<package>/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `<package>/transports/rpc`. Existing `<package>/client` imports retain their default client and URL-first factory.
