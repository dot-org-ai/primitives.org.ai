---
'digital-workers': minor
---

`notify.alert()`, and `notify()` with `priority: 'urgent'`, now use the first channel of a worker who has no Slack, SMS or phone contact. Such a worker, for example with only an email address, got nothing.
