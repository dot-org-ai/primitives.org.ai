---
'ai-workflows': minor
---

`retries` of a step in `ai-workflows/durable-execution` takes `attempts`: the most calls of the step, also the first one, with every adapter. `{ retries: { attempts: 1 } }` calls it once.

`limit` still works as before, but is deprecated, because it does not mean the same everywhere: the adapters in this process count all calls, and the Cloudflare adapter only those after the first. To replace it, use the same number for the adapters in this process, and `limit` + 1 for the Cloudflare adapter. Set only one of the two. `limit` of `DurableStep` and the workflow builder is not affected: it is the one of Workflows.

If you write an adapter of your own, read both: `attemptsOf(retries) ?? retries?.limit`. `limit` is now optional in the type. Code that passes this `StepConfig` on to Workflows or to `DurableStep` must set `limit` itself, to `attempts` - 1: they do not know `attempts`.
