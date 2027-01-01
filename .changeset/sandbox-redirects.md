---
'ai-evaluate': minor
---

**Security, Breaking:** the clients of the SDK in the sandbox refuse a redirect to another host. The other host got the token of the gateway, and what the script sent.

- **`ai` and `db.search({ semantic: true })`:** set the final address as `aiGatewayUrl` if your gateway redirects to another host or port. If you do not trust that host, replace the `aiGatewayToken`.
- **With `context: 'remote'`:** the same holds for `rpcUrl`. Its `token` went along only with a `compatibilityDate` before `2025-09-01`.

Such a call now fails with an error that names both hosts. Redirects on the same host, and from http to https there, still work.
