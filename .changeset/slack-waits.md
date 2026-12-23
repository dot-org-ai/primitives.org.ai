---
'digital-workers': minor
---

The Slack transport waits as long as Slack says in `Retry-After` when it gets too many requests, and then sends again. One call waits 30 seconds at most in all. If Slack asks for more, the delivery fails and the error says how long. Before, it failed at once.

A channel that is in `to` with and without the `#` gets the message once.
