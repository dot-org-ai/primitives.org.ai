---
"digital-workers": minor
---

**BREAKING:** `withWorkers` and `registerWorkerActions` are removed. Extend `$` with `workers` instead, which registers the `Worker.*` handlers and adds `notify`, `ask`, `approve` and `decide` in one call.

Before:

```ts
import { Workflow } from 'ai-workflows'
import { registerWorkerActions, withWorkers } from 'digital-workers'

Workflow(($) => {
  registerWorkerActions($)
  const worker$ = withWorkers($)

  $.on.Expense.submitted(async (expense) => {
    await worker$.notify(finance, `New expense: ${expense.amount}`)
  })
})
```

After, with `business-as-code` installed:

```ts
import { Workflow } from 'ai-workflows'
import { createDollar } from 'business-as-code'
import { workers } from 'digital-workers'

Workflow((workflow) => {
  const $ = createDollar({ workflow }).extend(workers)

  $.on.Expense.submitted<Expense>(async (expense, $) => {
    await $.notify(finance, `New expense: ${expense.amount}`)
  })
})
```
