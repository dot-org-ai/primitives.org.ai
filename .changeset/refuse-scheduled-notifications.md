---
'digital-workers': minor
---

**Breaking: `notify.schedule()` now throws a "not supported" error.** It returned `scheduled: true`, but it never stored or sent the notification. Call `notify()` from a scheduler instead, such as a workflow step that sleeps or the alarm of a Durable Object.
