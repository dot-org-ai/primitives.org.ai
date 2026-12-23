---
'digital-workers': minor
'human-in-the-loop': minor
---

A time limit of `Infinity` now means no limit, and a very long one works. Before, a limit of 2^31 milliseconds (almost 25 days) or more ran out after about 1 ms, because `setTimeout()` cannot hold it.

- **`Infinity`**: no limit. A request gets no expiry date, and a background check does not run.
- **Longer than 2^31 - 1 ms**: a timer is cut to that, almost 25 days. A deadline that is stored as a date, such as `expiresAt`, is kept in full.
- **`NaN` and negative numbers**: refused with a `RangeError` that names the option. `submitRequest()` and `AgentMessageBus.send()` return the error instead, as they do for other bad input. Before, some of these were ignored and others ran out at once, so **check code that passes a negative timeout to mean none**, and use `0` or `Infinity`.

**`0` means no limit in every timeout option.** That was already so for most. It is new for `storeTimeoutMs`, `heartbeatTimeout` and `requestFromAgent()`, where 0 ran out at once. `submitRequest()` now refuses a `timeout` of 0: it sent a request that nobody could answer, and a host that computes the time left until a deadline gets 0 when it has passed. The README of digital-workers has a table.

In digital-workers this concerns `storeTimeoutMs`, `checkIntervalMs`, `heartbeatTimeout`, the `timeout` of `submitRequest()`, `approve()`, `ask()`, `do()`, `browse()`, `requestFromAgent()` and handoffs, and the `ttl` of a message. `do()` and `browse()` also no longer leave a timer running after they finish.

In human-in-the-loop it concerns `timeout`, `defaultTimeout`, `slaMs`, the delays of `withRetry()` and of webhook retries, `batchWindowMs`, `checkExpirationInterval`, `resetTimeoutMs`, and the deadlines of `SLATracker`. A `checkExpirationInterval` of 0 or less still turns the checks off.
