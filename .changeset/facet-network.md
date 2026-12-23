---
'ai-evaluate': minor
---

**Security:** the `fetch` policy now holds for all code of a sandbox with a `facet`, and a sandbox can no longer affect another `sandboxId`. This includes REPL sessions with `allowNetwork: false`, which use a facet. The code in the sandbox now reaches only the facet of its own evaluation, and only the host decides what is loaded.

What is different:

- `outboundRpc` is also asked for the requests of the facet. They went to the network without it. Between evaluations, and when the facet runs in another isolate than `evaluate()`, they fail.
- Each call of a facet is two Durable Object requests, not one.
- `sandboxId` must not start with `ai-evaluate:door:`.
- `SandboxHost` no longer has the method `attached()`.
