---
'digital-tools': minor
---

The Mixpanel provider reads the answers of Mixpanel:

- `track()`, `page()`, `identify()` and `alias()` return `true` when Mixpanel accepts the record. They always returned `false`, and `healthCheck()` was never healthy, because Mixpanel answers with a bare `1` unless it is asked for details.
- `runQuery()` returns the counts of each event by day, and by the property in `dimensions`. It sent the events in a form that Mixpanel does not take, did not send the dimension, and read the answer wrongly.
- **Breaking:** `runQuery()` throws without `metrics`, and with more than one dimension.
- `getReport()` reads the saved Insights report with that ID. It called an address that is not in the documentation of Mixpanel.
- **Breaking:** `createdAt` and `updatedAt` of a report are optional in the types. Mixpanel does not give them, and the provider returned the time of the call.
