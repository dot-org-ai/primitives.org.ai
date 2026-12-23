---
'digital-workers': minor
---

`notify()` now does what its options `fallback` and `timeout` say. It used to ignore both.

- `fallback: true`: if no chosen channel works, it tries the worker's other channels that have a transport, one by one, until one does. `via` and `delivery` in the result list every channel it tried.
- `timeout`: the milliseconds that each channel may take. After that the channel counts as failed, but the message may still arrive, so with `fallback` a person may get it twice. If a worker's own dispatcher takes longer, `notify()` rejects. 0 and `Infinity` mean no limit, and `NaN` or a negative number is refused.

**If you already pass these options, they now take effect.** `context` still has no effect on notifications and is marked as deprecated. Use `metadata`.
