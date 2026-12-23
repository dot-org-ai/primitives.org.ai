---
'digital-workers': minor
'human-in-the-loop': minor
---

**Security fix:** an approval after the deadline of `approve.withDeadline()` no longer counts.

A deadline in the past was passed on as a timeout of 0, which a person from `personAsWorker()` takes as no limit, so any later approval counted. Now:

- When the deadline has passed, `approve.withDeadline()` asks nobody and throws an error with the name `TimeoutError`. Before, it sent the request, so **catch this error**.
- That includes a deadline that passes while a role is resolved. The worker gets the time that is left just before it is asked.
- An approval at or after the deadline throws the same error, also from a worker that ignores its timeout. If the worker or the channel itself fails after the deadline, as a person from `personAsWorker()` does, you get the `TimeoutError` with that error as its `cause`. An error before the deadline stays as it is.
- `approve.withDeadline()` ends at the deadline, also when the worker, the role or the channel never answers. What comes later is ignored.
- An invalid date throws a `RangeError` that says so.

A request whose timeout passes while the store saves it is no longer sent, by `personAsWorker()` and by `submitRequest()`.
