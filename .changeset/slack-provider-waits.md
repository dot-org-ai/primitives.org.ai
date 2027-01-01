---
'digital-tools': minor
---

The Slack provider waits as long as Slack says in `Retry-After` when it gets too many requests, and then sends again. One call to Slack waits 30 seconds at most in all. If Slack asks for more, the method throws and the error says how long.
