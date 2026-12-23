---
'digital-workers': minor
---

The Slack transport sends a message to every recipient in `to`, as the email transport does. It sent to the first only and reported a success. Each recipient gets a message of its own. An approval or a question has the same `requestId` for all of them. For several recipients the result is a success only if every message was sent, `metadata.deliveries` has the result for each, and there is no `messageId` for all together.
