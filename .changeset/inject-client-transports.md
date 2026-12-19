---
"digital-tools": minor
"digital-objects": minor
---

Use `digital-tools/client/core` or `digital-objects/client/core` to supply a transport and an explicit URL without loading RPC. Each package exposes its HTTP adapter as `rpcTransport` from `./transports/rpc`. Existing `./client` imports retain their default client and URL-first factory.
