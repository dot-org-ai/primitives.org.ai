---
"ai-functions": minor
---

`@smithy/signature-v4` and `@aws-crypto/sha256-js` are now listed as optional peer dependencies. The Bedrock batch code already loaded them to sign requests. Install both to use it; without them it still logs a warning and sends unsigned requests.

Signatures now include the `host` header, which AWS requires. Two kinds of requests had a wrong signature and are fixed:

- Calls through Cloudflare AI Gateway are signed for Amazon's URL instead of the gateway's.
- `createBedrockBatchJob` encodes the S3 key of its upload, so a job name or prefix can have spaces and other special characters. It refuses a `.` or `..` part, which sent the upload to another key than the job reads.
