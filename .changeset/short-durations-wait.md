---
'ai-workflows': minor
---

No bindings, migrations or variables change.

**`sleep()` and `waitForEvent()` in a Cloudflare Workflow now wait as long as a short duration says.**
Workflows does not understand forms such as `'500ms'`, `'30s'` or `'1h'`. With the version of
Miniflare that we tested, an instance that slept for `'500ms'` stopped and never finished. This
covers `ctx.sleep()` and `ctx.waitForEvent()` of `ai-workflows/durable-execution`, and `ctx.sleep()`
in a `DurableStep`. Forms that Workflows documents, such as `'1 hour'`, are passed on unchanged.

`ctx.waitForEvent(name, 0)` now times out at once, as it does without Workflows. Until now Workflows
waited for its default of 24 hours.

An instance that is running when you deploy this can repeat a sleep in a short form that it had
already passed, because Workflows recognizes a sleep by its duration. A `waitForEvent()` that is
already waiting keeps the deadline that it had.
