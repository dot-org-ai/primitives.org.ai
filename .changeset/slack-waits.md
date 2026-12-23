---
'digital-workers': minor
---

The Slack transport waits as long as Slack says in `Retry-After` when it gets too many requests, and then sends again. The message to one recipient waits 30 seconds at most in all, so several recipients can take longer. If Slack asks for more, the delivery fails and the error says how long. It also fails if the message would go out after the `timeout` of the request, or after the deadline of `approve.withDeadline()`, so nobody is asked then. A wait below one second is one second. Before, it failed at once.

A channel that is in `to` with and without the `#` gets the message once.
