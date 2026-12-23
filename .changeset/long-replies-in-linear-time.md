---
'digital-workers': minor
---

Security: `parseApprovalReply()` reads an email with a text and an HTML version in time that grows with its length. Anybody could send one of 400 KB that took a minute of processor time. It now takes a tenth of a second. Nothing changes for callers; update if you read emails from outside.
