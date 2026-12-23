---
'digital-workers': minor
---

Security: `parseApprovalReply()` reads an email with a text and an HTML version in time that grows with its length. Anybody could send one of up to 400 KB that took a minute of processor time: with many short lines in the HTML version, or with many line separators (U+2028) in the text. It now takes a tenth of a second. Nothing changes for callers; update if you read emails from outside.
