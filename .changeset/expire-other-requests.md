---
'digital-workers': minor
---

One request that the store cannot expire no longer keeps other overdue requests open. The timeout checker of `HumanRequestProcessor` stopped at the first error, so if the store failed for the same request each time, the requests after it never expired and `onTimeout` did not run for them. Now it goes on with the others and tries the failed one again at the next interval. A write that hangs no longer holds up the others either.

New option `logger` of `HumanRequestProcessor`, with the `Logger` that `createSlackTransport()` takes. It hears of each failure with the `requestId`, and of a failed `listExpired()`. Without it these failures stay silent, as before.
