---
'digital-workers': minor
---

The email transport answers in a thread. A `threadId` that is the Message-ID of an email, such as `<abc@mail.example.com>`, is sent in the headers `In-Reply-To` and `References`. `sendNotification()` and `sendApprovalRequest()` take it as `inReplyTo`, and give the same result for any other text.

**Breaking:** with any other `threadId`, the email is not sent, and the result has the reason in `error`. The transport ignored it. The ID that `ask()` and `approve()` give is no thread, and starts a new one, as before.
