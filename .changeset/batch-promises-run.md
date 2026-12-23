---
'ai-database': minor
---

A `DurablePromise` with the priority `batch` does its work when an `ExecutionQueue` or a `ClickHouseDurableProvider` is the scheduler. It stayed pending forever. The work now starts when the batch window ends, when the batch is full, or when you call `flush()`. `flush()` also includes promises made just before, which the store still saves. The window and a full batch do not wait for those, so a store that never answers does not hold back the others.

- **`flush()` returns when the work is done**, so it can take longer than before. This also holds for `close()` of `ClickHouseDurableProvider`, and for the flush at the end of the process. On SIGINT or SIGTERM an `ExecutionQueue` waits for the work without a time limit, and a second signal ends the process at once.
- **`close()` and the end of the process also wait for a batch that runs already.** `flush()` does not, so that work can call it. If the work of a batch calls `close()`, it starts the remaining work and returns without waiting for any, because its own batch is one of those it would wait for. Without AsyncLocalStorage `close()` cannot tell who calls, and never waits for batches that run already.
- **Work that waits for another batch promise** can wait forever once such work takes all places. Name the other promise in `dependsOn` instead.
- **A scheduler of your own** must call the new `promise.run()` when the promise is due. If its `flush()` should include promises that the store still saves, give it the optional `willEnqueue()`.
- With `ClickHouseDurableProvider` as the store, a promise is in the batch of that provider, not of the one that was made last. The row of its action keeps all its columns when the batch is recorded, and a `cancel()` at that moment is not overwritten.
- **Breaking: `registerProvider()` refuses a `BatchProvider` with `supportsBatch: true`.** The queue sent its requests without their arguments and never read the results, so these promises stayed pending. Do not register it, and the queue does the work of each promise itself, without the discount of a batch. One with `supportsBatch: false` is still accepted.
