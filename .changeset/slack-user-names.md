---
'digital-workers': minor
---

A Slack target such as `@alice` still fails, but the error now says why and what to use: the user ID, which `lookupUserByEmail()` finds. The documentation promised that `@user` works, but the transport never looked the name up.
