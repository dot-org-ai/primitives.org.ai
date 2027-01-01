# ai-workflows

![Stability: Beta](https://img.shields.io/badge/stability-beta-yellow)

**Event-driven AI workflows shouldn't require a PhD in distributed systems.**

You have business logic that needs to react to events, run on schedules, and coordinate parallel tasks. Traditional workflow engines make you wade through XML configs, learn proprietary DSLs, and debug mysterious state machines. You just want to write `$.on.Order.placed(handler)` and have it work.

```typescript
import { Workflow } from 'ai-workflows'

const workflow = Workflow($ => {
  $.on.Customer.created(async (customer: any, $) => {
    await $.send('Email.welcome', { to: customer.email })
  })

  $.every.Monday.at9am(async ($) => {
    $.log('Weekly standup reminder')
  })
})

await workflow.start()
```

That's it. No YAML. No state machine diagrams. Just JavaScript.

## Installation

```bash
npm install ai-workflows
```

## Quick Start

### Event Handlers

React to events with the `$.on` pattern. Events follow `Noun.verb` naming. Their data has the type `unknown`. Give the parameter the type that you expect, such as `(order: Order, $)`. Nothing checks the data against that type, so check data that you do not trust:

```typescript
Workflow($ => {
  $.on.Order.placed(async (order: any, $) => {
    $.log('Processing order', order.id)
    await $.send('Inventory.reserve', { items: order.items })
    await $.send('Payment.charge', { amount: order.total })
  })

  $.on.Payment.completed(async (payment: any, $) => {
    await $.send('Order.fulfill', { orderId: payment.orderId })
  })

  $.on.Payment.failed(async (payment: any, $) => {
    await $.send('Customer.notify', {
      message: 'Payment failed',
      orderId: payment.orderId
    })
  })
})
```

### Scheduled Tasks

Natural scheduling with `$.every`:

```typescript
Workflow($ => {
  // Simple intervals
  $.every.hour(async ($) => {
    $.log('Hourly health check')
  })

  // Day + time combinations
  $.every.Monday.at9am(async ($) => {
    const report = await $.do('Analytics.weeklyReport', {})
    await $.send('Slack.post', { channel: '#metrics', report })
  })

  $.every.weekday.at8am(async ($) => {
    $.log('Good morning! Time to standup.')
  })

  // Precise intervals
  $.every.minutes(30)(async ($) => {
    await $.send('Cache.refresh', {})
  })
})
```

**Available schedules:**

| Intervals | Days | Times |
|-----------|------|-------|
| `$.every.second` | `$.every.Monday` | `.at6am` `.at7am` `.at8am` |
| `$.every.minute` | `$.every.Tuesday` | `.at9am` `.at10am` `.at11am` |
| `$.every.hour` | `$.every.Wednesday` | `.at12pm` `.atnoon` |
| `$.every.day` | `$.every.Thursday` | `.at1pm` `.at2pm` `.at3pm` |
| `$.every.week` | `$.every.Friday` | `.at4pm` `.at5pm` `.at6pm` |
| `$.every.month` | `$.every.Saturday` | `.at7pm` `.at8pm` `.at9pm` |
| `$.every.minutes(n)` | `$.every.Sunday` | `.atmidnight` |
| `$.every.hours(n)` | `$.every.weekday` | |
| | `$.every.weekend` | |

## The Cascade Pattern

Not every problem can be solved with code. Some need AI. Some need human judgment. The cascade executor tries each tier in sequence, escalating only when needed:

```
Code -> Generative AI -> Agentic AI -> Human
```

```typescript
import { CascadeExecutor } from 'ai-workflows'

const processRefund = new CascadeExecutor({
  cascadeName: 'refund-processor',

  tiers: {
    // Tier 1: Deterministic rules (fastest, cheapest)
    code: {
      name: 'rule-based-refund',
      execute: async (request: any) => {
        if (request.amount < 50 && request.reason === 'defective') {
          return { approved: true, method: 'original-payment' }
        }
        throw new Error('Rules inconclusive')
      }
    },

    // Tier 2: AI analysis for complex cases
    generative: {
      name: 'ai-refund-analysis',
      execute: async (request: any, ctx) => {
        const analysis = await analyzeRefundRequest(request)
        if (analysis.confidence > 0.9) {
          return { approved: analysis.shouldApprove, reason: analysis.explanation }
        }
        throw new Error('Confidence too low')
      }
    },

    // Tier 3: Agent with tool access
    agentic: {
      name: 'refund-agent',
      execute: async (request: any, ctx) => {
        return await refundAgent.process(request)
      }
    },

    // Tier 4: Human review for edge cases
    human: {
      name: 'human-review',
      execute: async (request: any) => {
        return await createHumanTask({
          type: 'refund-review',
          data: request,
          assignTo: 'support-team'
        })
      }
    }
  },

  // Default timeouts per tier
  useDefaultTimeouts: true,  // code: 5s, generative: 30s, agentic: 5m, human: 24h
})

const result = await processRefund.execute(refundRequest)
console.log(`Resolved by ${result.tier} tier in ${result.metrics.totalDuration}ms`)
```

### Cascade Features

- **Automatic escalation** - Failed tiers escalate to the next level
- **Tier timeouts** - Each tier has configurable time limits
- **Retry support** - Configure retries with exponential backoff per tier
- **Skip conditions** - Skip tiers based on input characteristics
- **5W+H audit trail** - Full event log: who, what, when, where, why, how

## Dependency Graphs

For complex workflows with interdependent steps, use the dependency graph to ensure correct execution order:

```typescript
import { CircularDependencyError, DependencyGraph } from 'ai-workflows'

const graph = new DependencyGraph()

// Steps with no dependencies run first (level 0)
graph.addNode('fetch-user')
graph.addNode('fetch-products')

// Dependent steps run after their dependencies complete
graph.addNode('validate-cart', { dependsOn: ['fetch-user', 'fetch-products'] })
graph.addNode('calculate-shipping', { dependsOn: 'fetch-products' })
graph.addNode('apply-discounts', { dependsOn: 'validate-cart' })
graph.addNode('process-payment', { dependsOn: ['apply-discounts', 'calculate-shipping'] })

// Automatic cycle detection
try {
  graph.addNode('bad-step', { dependsOn: 'process-payment' })
  graph.addEdge('bad-step', 'fetch-user')  // Would create a cycle!
} catch (e) {
  if (!(e instanceof CircularDependencyError)) throw e
  console.log('Caught circular dependency:', e.cyclePath)
}
```

### Topological Sort

Execute steps in dependency order:

```typescript
import { topologicalSort, getExecutionLevels } from 'ai-workflows'

const steps = [
  { id: 'A', dependencies: [] },
  { id: 'B', dependencies: ['A'] },
  { id: 'C', dependencies: ['A'] },
  { id: 'D', dependencies: ['B', 'C'] },
]

// Linear execution order
const { order } = topologicalSort(steps)
// => ['A', 'B', 'C', 'D']

// Parallel execution groups
const levels = getExecutionLevels(steps)
// => [
//   { level: 0, nodes: ['A'] },        // Run first
//   { level: 1, nodes: ['B', 'C'] },   // Run in parallel
//   { level: 2, nodes: ['D'] }         // Run after B and C complete
// ]
```

### Graph Execution

Run a `WorkflowBuilder` definition level by level, with independent steps in parallel:

```typescript
import { DurableGraph, TopologicalExecutor, WorkflowBuilder } from 'ai-workflows/worker'

const graph = DurableGraph.fromBuilder(
  WorkflowBuilder.create('order')
    .step('validate', validateOrder)
    .step('charge', chargePayment).dependsOn('validate')
    .step('reserve', reserveStock).dependsOn('validate')
    .step('ship', shipOrder).dependsOn('charge', 'reserve')
)
const executor = new TopologicalExecutor(graph, { continueOnError: true })

// Inside a Cloudflare WorkflowEntrypoint. Each step is checkpointed.
const result = await executor.run(step, event.payload)
result.results.ship // Step output
result.errors // Errors by step ID
result.blocked // Steps skipped because a dependency failed

// In a Worker outside a Workflow. Retries and timeouts apply, but nothing is persisted.
await executor.run({ orderId: 'order-123' })
```

Inside a Cloudflare Workflow, a failing step without `retries` is called up to 6 times, because
Workflows adds 5 retries by default. The same holds for `DurableStep`, and for `ctx.step()` of the
Cloudflare adapter in `ai-workflows/durable-execution`. A step that must run once, such as a payment
or a paid model call, needs `.retries({ limit: 0 })` here, `{ retries: { limit: 0 } }` in a
`DurableStep`, and `{ retries: { attempts: 1 } }` in `ctx.step()`. Outside a Workflow there are no
default retries, and `step()` of the Cloudflare adapter itself, outside a workflow body, ignores all
settings. `ctx.step.metadata.retries` of a step in a `TopologicalExecutor`, and `ctx.metadata.retries`
in a `DurableStep`, report the limit that applies.

Set `maxConcurrency` to limit how many steps run at once. To limit how long a step waits for
a dependency, use `.dependsOn('charge', { timeout: '30 seconds' })`. A hard dependent then
fails with `DependencyTimeoutError`. A soft one runs without the result. The dependency itself
keeps running.

Outside Workflows, store `executor.getStateSnapshot()` and pass it to a new executor as
`resumeFrom` to continue an interrupted run.

## Barriers and Joins

Coordinate parallel operations with barrier semantics:

```typescript
import { waitForAll, waitForAny, Barrier, withConcurrencyLimit } from 'ai-workflows'

// Wait for all parallel tasks
const results = await waitForAll([
  fetchUserData(userId),
  fetchOrderHistory(userId),
  fetchRecommendations(userId),
], { timeout: 5000 })

// Wait for N of M (e.g., 2 of 3 replicas)
const { completed, pending } = await waitForAny(2, [
  writeToReplica1(data),
  writeToReplica2(data),
  writeToReplica3(data),
])

// Manual barrier for complex coordination
const barrier = new Barrier(3, {
  timeout: 10000,
  onProgress: ({ arrived, expected, percentage }) => {
    console.log(`${arrived}/${expected} (${percentage}%)`)
  }
})

// In parallel handlers...
barrier.arrive(resultFromWorker1)
barrier.arrive(resultFromWorker2)
barrier.arrive(resultFromWorker3)

// Wait for all to arrive
const allResults = await barrier.wait()
```

### Concurrency Control

Limit parallel executions to prevent overwhelming downstream services:

```typescript
const urls = ['https://example.com/1', 'https://example.com/2' /* … */]

// Process 5 at a time
const results = await withConcurrencyLimit(
  urls.map(url => () => fetch(url)),
  5,  // max concurrent
  { collectErrors: true }  // don't fail fast
)
```

## Standalone API

Use `on`, `every`, and `send` for global registration outside of a workflow:

```typescript
import { on, every, send } from 'ai-workflows'

// Register handlers
on.Customer.created(async (customer: any, $) => {
  await $.send('Email.welcome', { to: customer.email })
})

every.hour(async ($) => {
  $.log('Background task running')
})

// Emit events from anywhere
await send('Customer.created', { name: 'Alice', email: 'alice@example.com' })
```

## Configuration

### Custom Cron Converter

Enable natural language scheduling with an AI-powered cron converter:

```typescript
import { write } from 'ai-functions'
import { setCronConverter, Workflow } from 'ai-workflows'

setCronConverter(async (description) => {
  // Use your AI service to convert natural language to cron
  const cron = await write`a cron expression with five fields for "${description}", and nothing else`
  return cron.trim()
})

// Now you can use natural language
const workflow = Workflow($ => {
  $.every('first Monday of the month at 9am', handler)
  $.every('every 15 minutes during business hours', handler)
})
```

Without a converter, `start()` and `registerWorkflow()` throw for such a schedule. `start()` does not wait for the converter, so check the result:

```typescript
await workflow.start()
await workflow.schedulesReady() // rejects if a schedule could not be converted
```

A workflow in `WorkflowServiceCore` reports a failed conversion through `getErrors()` and `setErrorHandler()`. `retry()` converts it again.

### Cascade Timeouts

Configure per-tier and total timeouts:

```typescript
const executor = new CascadeExecutor({
  tiers: { /* ... */ },

  // Custom timeouts per tier (milliseconds)
  timeouts: {
    code: 2000,        // 2 seconds
    generative: 15000, // 15 seconds
    agentic: 60000,    // 1 minute
    human: 3600000,    // 1 hour
  },

  // Or use defaults
  useDefaultTimeouts: true,  // code: 5s, generative: 30s, agentic: 5m, human: 24h

  // Total cascade timeout
  totalTimeout: 300000,  // 5 minutes max for entire cascade
})
```

### Retry Configuration

Add retries with exponential backoff:

```typescript
const executor = new CascadeExecutor({
  tiers: { /* ... */ },

  retryConfig: {
    code: { maxRetries: 2, baseDelay: 100 },
    generative: { maxRetries: 3, baseDelay: 1000, multiplier: 2 },
    agentic: { maxRetries: 1, baseDelay: 5000 },
  }
})
```

## Workflow Service

`ai-workflows/worker` hosts workflows for other Workers. Each tenant, environment,
namespace, branch and variant has its own `WorkflowStateDO` Durable Object.

`WorkflowService` serves one scope, read from the `WORKFLOW_SCOPE` variable. It refuses
connections until both the scope and the binding are configured. Callers cannot choose a
scope.

```jsonc
// wrangler.jsonc
"durable_objects": {
  "bindings": [{ "name": "WORKFLOW_STATE", "class_name": "WorkflowStateDO" }]
},
"migrations": [{ "tag": "v1", "new_sqlite_classes": ["WorkflowStateDO"] }],
"vars": {
  "WORKFLOW_SCOPE": { "tenant": "acme", "env": "live", "ns": "shop", "branch": "main", "variant": "control" }
}
```

A host with several tenants authenticates each caller and constructs the connection with that
caller's grant. The scope is fixed for the connection. `authorize` runs before every
operation and before a listener receives an event.

```typescript
import { WorkflowServiceSession } from 'ai-workflows/worker'

const session = await authenticate(request)
const service = new WorkflowServiceSession(env, {
  scope: session.scope, // from the verified session, never from request input
  authorize: () => sessions.isActive(session.id),
})
```

Everyone with access to a scope can read and destroy all of its workflows, for example with
`clear()`.

**Hosted workflows are stored** in the SQLite storage of the object: definition, state, status,
history, errors, metrics, delayed events and schedules. They survive idle time, restarts and
deployments, until you destroy them.

- A change is stored before the call returns. A call that is refused with an error changes
  nothing. State and event data must be structured-cloneable, and at most about 2 MB for each
  event and for the state, definition and errors of a workflow together. A delay must end
  before the year 2189.
- History keeps the latest 10,000 entries of each workflow, or about 10 MB if that is less.
- `getAll()`, `find()` and `emitToAll()` read the history of every workflow. `find()` and
  `emitToAll()` do so a part at a time, but a result must fit in the 128 MB of the object and in the
  32 MB of an RPC message. Read a large scope with `getAll({ limit, offset })`, or with `list()` and
  `get()`. `list()`, `listByName()`, `listByStatus()` and `getAggregateMetrics()` do not read
  history.
- Delayed events have no limit in number. All those of one workflow must fit in memory.
- An alarm sends delayed events and runs schedules. If the object stops halfway, the alarm runs
  again, but each event enters history **exactly once**.
- Each workflow is stored separately when its events and schedules are due. If that fails, for
  example because its state leaves no room, it tries again every minute until it succeeds.
- If a schedule missed several runs, it runs once and continues from there.
- Listeners are not stored. They are told of an event **at most once**, after it is stored, and
  end with their connection or when the object restarts. Subscribe again after reconnecting, and
  read `getEventHistory()` for what you missed.

To run the object on your computer you need Wrangler 4.35 or later. Older versions can lack the
storage interface that it uses, `ctx.storage.kv`.

Hosted workflows record and announce events; they run no code. Use
[`DurableGraph`](#graph-execution) with Cloudflare Workflows for steps that must finish.

Handler functions cannot run in another Worker, so a client creates workflows with
`createFromDefinition()` and listens with `subscribeToEvents()`. To run handlers, use
`WorkflowServiceCore` in the process that defines them. Each instance has its own workflows.

## Testing

Create isolated contexts for testing:

```typescript
import { createTestContext } from 'ai-workflows'

const $ = createTestContext()

// Call your handler
await orderHandler({ id: '123', total: 99.99 }, $)

// Assert on emitted events
expect($.emittedEvents).toContainEqual({
  event: 'Payment.charge',
  data: { amount: 99.99 },
})
```

## API Reference

### Core Workflow

| Export | Description |
|--------|-------------|
| `Workflow($)` | Create a workflow with $ context |
| `on` | Standalone event registration proxy |
| `every` | Standalone schedule registration proxy |
| `send(event, data)` | Emit events globally |
| `createTestContext()` | Create isolated $ for testing |

### Cascade Executor

| Export | Description |
|--------|-------------|
| `CascadeExecutor` | Tiered execution: code -> AI -> agent -> human |
| `TIER_ORDER` | `['code', 'generative', 'agentic', 'human']` |
| `DEFAULT_TIER_TIMEOUTS` | Default timeout per tier |

### Dependency Graph

| Export | Description |
|--------|-------------|
| `DependencyGraph` | DAG for workflow step dependencies |
| `topologicalSort(nodes)` | Sort nodes in dependency order |
| `getExecutionLevels(nodes)` | Group nodes for parallel execution |
| `CircularDependencyError` | Thrown when cycle detected |

### Barriers

| Export | Description |
|--------|-------------|
| `Barrier` | Manual synchronization point |
| `waitForAll(promises)` | Wait for all with timeout support |
| `waitForAny(n, promises)` | Wait for N of M to complete |
| `withConcurrencyLimit(tasks, n)` | Limit parallel executions |

## Related Packages

- [`ai-functions`](../ai-functions) - AI-powered functions with type safety
- [`ai-database`](../ai-database) - Durable event storage
- [`human-in-the-loop`](../human-in-the-loop) - Human workflow steps
- [`digital-workers`](../digital-workers) - Autonomous AI agents
