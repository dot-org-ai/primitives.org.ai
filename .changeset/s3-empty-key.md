---
'digital-tools': minor
---

The S3 provider refuses an empty key in every call that takes one. `delete('')` sent a DELETE for the bucket itself, and `createFolder('')` made an object named `/`.

Requests to a custom `endpoint` with `+` or another special character in its path are signed correctly. An `endpoint` that is not a URL now fails in `initialize()`, not at the first request.
