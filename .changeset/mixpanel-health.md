---
'digital-tools': minor
---

`healthCheck()` of Mixpanel no longer tracks a `health_check` event, which counted in your reports. With an `apiSecret`, it makes one query, which counts toward the limit of 200 per hour. Without one, it only sees whether Mixpanel answers and says so in `message`, because Mixpanel has no way to check a `projectToken`.
