---
'ai-evaluate': minor
---

**Security, Breaking:** `ai` in the sandbox refuses the name of a model that could change the address of a request, before it sends the token of the gateway. It also encodes the name, so the ARN of an inference profile works.
