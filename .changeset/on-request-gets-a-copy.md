---
'human-in-the-loop': minor
'services-as-software': minor
---

- `onRequest` of `human-in-the-loop` always gets a copy of the request. It got the object of the store itself if the store returns instances of a class, and it was not called for a request with a very deep input.
- If `clarificationTimeout` of `services-as-software` is longer than about 25 days, it is cut to that, as before. The error now says how long it waited, and not the time that you set.
