---
'digital-tools': minor
---

The S3 provider signs its requests and URLs as AWS checks them:

- `getSignedUrl()` returned URLs that AWS refused, for every key.
- Keys with spaces or other special characters work in all methods, and `list()` returns them without XML escapes. The `url` of a file is encoded. A key with a `.` or `..` part is refused, because a URL cannot express it.
- Binary uploads carry the hash of their bytes.
- A custom `endpoint` is signed with its own host and path instead of the AWS host.
- The new optional setting `sessionToken` allows temporary credentials.
