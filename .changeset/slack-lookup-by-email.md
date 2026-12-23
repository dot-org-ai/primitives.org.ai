---
'digital-workers': minor
---

`lookupUserByEmail()` of the Slack transport finds the user. It sent the address as JSON, which Slack ignores for this method, so it always returned `null`.
