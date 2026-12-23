---
'services-as-software': minor
---

The event stream of an invocation ends when the buyer accepts the result. A stream that started after the acceptance waited for ever.

A stream that started before gets the `ACCEPTED` event and ends. It gets no events of a later dispute: to follow that, start a new stream after `dispute()`.
