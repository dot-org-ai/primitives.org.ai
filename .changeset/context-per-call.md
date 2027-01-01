---
'ai-database': minor
---

Security: `withContext()` keeps the settings of each call apart, in every runtime with AsyncLocalStorage. They were on one stack for the whole process, so when two calls overlapped, such as two requests to one server or Worker, a `DurablePromise` of one call was saved in the store of the other, with the other's `actor`. `getCurrentContext()` gave the other's settings too, also to code outside every `withContext()`. If your process uses `withContext()` for several customers, check the stored actions for records of another customer.

- A `DurablePromise` takes the context in which you make it. Its work runs in that context, also after `retry()`. The timer of a batch runs in no call's context.
- **Breaking: without AsyncLocalStorage, `withContext()` rejects while another one is running**, because the runtime cannot tell them apart. This concerns browsers, and Workers without the flag `nodejs_compat` or `nodejs_als`. Calls one after the other work, and so does a nested call before the first `await` of the outer one. For the rest, give `provider`, `actor` and `priority` to each `DurablePromise`.
- **Not fixed without AsyncLocalStorage:** In such a runtime two cases still get the wrong settings, without an error. While exactly one `withContext()` runs, code of another call outside every `withContext()` gets its store and settings. So does code that a call which has ended left running. Give `provider`, `actor` and `priority` to each `DurablePromise` there.
- **Breaking: `setDefaultContext()` inside `withContext()` no longer changes the context of the running call.** It sets the default for code outside `withContext()`, and what a later `withContext()` does not set itself.
