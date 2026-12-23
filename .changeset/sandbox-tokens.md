---
'ai-evaluate': minor
---

**Security, Breaking:** the code in the sandbox can no longer read the tokens in `sdk`. `aiGatewayToken` and `token` were in the code of the worker, next to the script. Now they stay on the host, which adds them to the requests of `ai` and of the RPC client.

What you must do:

- **Replace these tokens** if you ran code of others, or of a model, with one of them.
- **Export `OutboundGateway` from your Worker** if you call `evaluate()` there with a token, as for an allowlist: `export { OutboundGateway } from 'ai-evaluate/worker'`, with a compatibility date of `2025-11-17` or later. Without it, the evaluation fails with an error that says so. `ai-evaluate/node` needs no change.

What is different:

- A request that the script itself sends to the gateway with `fetch()` has no token.
- If a server repeats the token in its answer, the script gets `(token)` there.
- With a token, each request of the SDK can have up to 64 MB, and each answer up to 32 MB.
- `ai` refuses more names of models: with `?`, `#`, a control character, `//`, or a `/` at the start.
- `rpcUrl` must be an http(s) URL, and neither it nor `aiGatewayUrl` can have a `#` part.
- The script can still use `ai` and the RPC client, so it can spend money. Give it a token of its own with a limit.
- The builders of `ai-evaluate/static` have no host. A token that you give them is in the code, as before.
