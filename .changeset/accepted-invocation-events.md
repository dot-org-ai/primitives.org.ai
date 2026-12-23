---
'services-as-software': minor
---

The event stream of an invocation ends when the buyer accepts the result. A stream that started after the acceptance waited for ever.

A stream that started before gets the `ACCEPTED` event and ends. To follow a dispute after an acceptance, start a new stream.
