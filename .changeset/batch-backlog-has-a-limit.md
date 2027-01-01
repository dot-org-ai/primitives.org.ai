---
'ai-experiments': minor
---

**Breaking:** `createBatchBackend()` keeps at most 10,000 events while `send` fails, and drops the oldest ones over that, with one warning until sending works again. The backlog had no limit, but with more than about 100,000 events, all of them were lost. Set `maxBacklog` for another limit, or to `Infinity` to keep all.

`send` gets at most `batchSize` events in each call, so `flush()` can call it several times. It got the whole backlog at once.

After a failure, a new event no longer sends the backlog again at once, but only after a wait that grows from a second to a minute. With a `flushInterval`, the timer sends it again after that wait, also without a new event. `flush()` still sends at once, and still does not reject if that fails. It now also waits for the requests that are under way, so `process.exit()` after it loses none of them.
