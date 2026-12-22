---
"ai-functions": minor
---

`@smithy/signature-v4` and `@aws-crypto/sha256-js` are now listed as optional peer dependencies. The Bedrock batch code already loaded them to sign requests. Install both to use it; without them it still logs a warning and sends unsigned requests.

Signatures now include the `host` header, which AWS requires.
