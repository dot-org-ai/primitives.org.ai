# digital-workers

![Stability: Beta](https://img.shields.io/badge/stability-beta-yellow)

**You're building AI-powered workflows. But who should actually do the work?**

Sometimes it's an AI agent operating autonomously. Sometimes it requires human judgment. Often it's both working together. And as AI capabilities evolve, you need workflows that can adapt without rewriting everything.

`digital-workers` gives you a single interface that works whether the worker is human or AI - so you can design once and swap implementations as your needs change.

## The Problem

```typescript
// Without digital-workers: You're locked into implementation details
if (task.requiresHumanJudgment) {
  await sendSlackToAlice(task.description)
  const approval = await waitForSlackResponse()
  // Different code path for humans...
} else {
  await callAIAgent(task.description)
  // Completely different code path for AI...
}
```

Your workflow logic becomes tangled with *who* does the work instead of *what* needs to happen.

## The Solution

```typescript
// With digital-workers: Define what, not who
await $.approve('Deploy v2.0 to production', alice, { via: 'slack' })
```

The same code works whether `alice` is:
- A human product manager who gets a Slack notification
- An AI agent that evaluates deployment criteria autonomously
- A supervised AI that escalates to humans for high-risk decisions

## Quick Start

### 1. Install

```bash
pnpm add digital-workers ai-workflows business-as-code
```

### 2. Define Your Workers

```typescript
import type { Worker } from 'digital-workers'

const alice: Worker = {
  id: 'user_alice',
  name: 'Alice',
  type: 'human',
  status: 'available',
  contacts: {
    email: 'alice@company.com',
    slack: { workspace: 'acme', user: 'U123' },
  },
}

const codeReviewer: Worker = {
  id: 'agent_reviewer',
  name: 'Code Reviewer',
  type: 'agent',
  status: 'available',
  contacts: {
    api: { endpoint: 'https://api.internal/reviewer' },
  },
}
```

### 3. Build Your Workflow

```typescript
import { Workflow } from 'ai-workflows'
import { createDollar } from 'business-as-code'
import { workers } from 'digital-workers'

const workflow = Workflow(workflow => {
  const $ = createDollar({ workflow }).extend(workers)

  $.on.Expense.submitted<Expense>(async (expense, $) => {
    // Notify the finance team
    await $.notify(finance, `New expense: ${expense.amount}`)

    // Request approval from manager
    const approval = await $.approve(
      `Expense: $${expense.amount} for ${expense.description}`,
      manager,
      { via: 'slack' }
    )

    if (approval.approved) {
      await $.notify(expense.submitter, 'Your expense was approved!')
    }
  })
})
```

`$.extend(workers)` registers the `Worker.*` handlers and adds the verbs below to `$`. Handlers receive the same extended `$`.

## What You Can Do

### Notify - Send Messages

```typescript
await $.notify(target, 'Deployment complete', {
  via: 'slack',
  priority: 'urgent',
})
```

### Ask - Request Information

```typescript
const result = await $.ask<{ priority: string }>(
  target,
  'What priority should this be?',
  { schema: { priority: 'low | normal | high' } }
)
console.log(result.answer.priority) // 'high'
```

### Approve - Get Sign-off

```typescript
const result = await $.approve(
  'Deploy v2.0 to production',
  manager,
  { via: 'slack', timeout: 3600000 }
)

if (result.approved) {
  console.log(`Approved by ${result.approvedBy?.name}`)
}
```

### Decide - Make Choices

```typescript
const result = await $.decide({
  options: ['React', 'Vue', 'Svelte'],
  context: 'Choosing a frontend framework',
  criteria: ['DX', 'Performance', 'Ecosystem'],
})

console.log(result.choice)     // 'React'
console.log(result.reasoning)  // 'React offers the best ecosystem...'
console.log(result.confidence) // 0.85
```

## Teams

Group workers with shared contacts:

```typescript
import { Team } from 'digital-workers'

const engineering = Team({
  id: 'team_eng',
  name: 'Engineering',
  members: [alice, bob, codeReviewer],
  contacts: {
    slack: '#engineering',
    email: 'eng@company.com',
  },
  lead: alice,
})

// Notify the whole team
await $.notify(engineering, 'Sprint planning in 10 minutes')
```

## Standalone Usage

Use outside of workflows:

```typescript
import { notify, ask, approve, decide } from 'digital-workers'

// Simple notification
await notify(alice, 'Task completed', { via: 'slack' })

// Ask variants
await ask(alice, 'What is the status?')
await ask.ai('What is our refund policy?', { policies: [...] })
await ask.yesNo(manager, 'Should we proceed?')

// Approval variants
await approve('Deploy to production', manager)
await approve.all('Major change', [cto, vpe, securityLead])  // All must approve
await approve.any('Urgent fix', [alice, bob])                // Any one can approve

// Decision variants
await decide({ options: ['A', 'B', 'C'], criteria: ['cost', 'time'] })
await decide.yesNo('Should we proceed?', context)
await decide.prioritize(['Task 1', 'Task 2', 'Task 3'])
```

### Transports for several customers

`transport.register()` adds a transport to a registry that the whole process shares, and the
last registration wins. That is right for a process that serves a single tenant. A process
that serves several customers must keep a set of transports for each, and pass it to every call:

```typescript
import { approve, notify, type TransportRegistry } from 'digital-workers'

const transports: TransportRegistry = new Map()
createSlackTransport(customer.slack).register(transports)
createEmailTransport(customer.email).register(transports)

await notify(alice, 'Task completed', { transports })
await approve('Deploy to production', manager, { transports })
```

`notify`, `ask`, `approve` and their variants then use nothing else, also when the set lacks a
transport. They throw when `transports` is `undefined`, which is usually a failed lookup.
Give load balancers their own `metricsCollector` for the same reason.

## Who May Decide

`createHumanRequestProcessor()` sends requests to Slack or email and records the answers. A response counts only when it comes from a person who was asked:

| Request sent to | Who may respond |
|---|---|
| A Slack user ID or an email address | That person |
| A Slack channel or a group address, with `responders` | The people in `responders` |
| A Slack channel, without `responders` | Nobody for an approval, so `submitRequest()` refuses to send it. Anyone in the channel for a question |

```typescript
await processor.submitRequest({
  type: 'approval',
  target: '#deployments',
  responders: ['U012AB3CD', 'U045EF6GH'], // Slack user IDs, not names
  content: 'Deploy v2.1.0 to production?',
  transport: 'slack',
})

// In the route that receives Slack interactions, with the body exactly as received
await processor.handleSlackWebhook({ headers, body })
```

Any other response returns `success: false` with a reason, and the request stays pending. `handleSlackWebhook()` verifies Slack's signature. An email From header can be forged, so verify the sender (SPF, DKIM or DMARC) before you pass a reply to `handleWebhook()`.

An email reply approves only when its first line holds a clear decision, such as "APPROVED", above the first sign of a quoted or forwarded message. The requester wrote the quoted text, so text below that sign can stop an approval but never give one. Ask people who reply below the quote to write their decision at the top.

Show `result.notes` to a person before you act. They hold every other line of the reply that has no quote mark, including the greeting, mail headers and signature. One full copy of the request is left out. A condition with unusual words is not always recognized.

Some text that the approver did not type can stop an approval, and the request then stays pending so that you can ask again. Examples are a banner that the approver's mail system adds, such as "[EXTERNAL] Do not open links", and a word such as "not", "only" or "first" in a signature or in the description of a logo. The name of your own sender can do it too if it holds two such words, as in "First Half Capital". Send approval requests under a simpler name, such as "Half Capital".

Outlook quotes the request without marks. `handleWebhook()` recognizes it because it knows what was sent. If you call `parseApprovalReply()` yourself, pass the email that you sent as `{ sent }`, with its `from`, `to` and `replyTo`. Their names are not read as conditions in quoted mail headers, so take them from your configuration and never from the content of a request. Otherwise a condition or question in the request stops the approval.

## How It Fits Together

```
┌─────────────────────────────────────────────────────────┐
│                    ai-workflows                         │
│              (orchestrates work execution)              │
└────────────────────────┬────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────┐
│                  digital-workers                        │
│         (abstract interface for work & workers)         │
└────────────────────────┬────────────────────────────────┘
                         │
           ┌─────────────┴─────────────┐
           ▼                           ▼
┌─────────────────────┐   ┌─────────────────────────────┐
│  autonomous-agents  │   │     human-in-the-loop       │
│  (AI implementation)│   │   (human implementation)    │
└─────────────────────┘   └─────────────────────────────┘
```

- **digital-workers**: The abstract `Worker` interface, action types, and communication patterns
- **autonomous-agents**: Implements `Worker` for AI agents with autonomous decision-making
- **human-in-the-loop**: Implements `Worker` for humans with approval workflows and notifications
- **ai-workflows**: Orchestrates work execution with durable, event-driven workflows

## Advanced Features

### Capability Tiers

Route work based on agent capabilities:

```typescript
import { matchTierToComplexity, canExecuteAtTier } from 'digital-workers'

const tier = matchTierToComplexity({ reasoning: 'high', toolUse: true })
// Returns: { tier: 'agentic', confidence: 0.9 }
```

### Load Balancing

Distribute work across available workers:

```typescript
import { createLeastBusyBalancer, createCapabilityRouter } from 'digital-workers'

const balancer = createLeastBusyBalancer(workers)
const router = createCapabilityRouter(agents)
```

### Error Escalation

Automatic escalation when things go wrong:

```typescript
import { createEscalationEngine, createEscalationPolicy } from 'digital-workers'

const policy = createEscalationPolicy({
  maxRetries: 3,
  escalationPath: ['junior-agent', 'senior-agent', 'human'],
})

const engine = createEscalationEngine(policy)
```

### Image and Video Gateways

`image()` and `video()` send requests to a gateway you configure. There is no default host.

```typescript
await image('A quiet harbor', { gatewayUrl: 'https://images.example.com' })
```

| Primitive | Settings, in order of precedence |
| --- | --- |
| `image()` | `gatewayUrl`, `AI_GATEWAY_URL`, `IMAGE_GATEWAY_URL` |
| `video()` | `gatewayUrl`, `VIDEO_WORKER_URL` (complete endpoint), `VIDEO_GATEWAY_URL` |

Without a gateway, image calls reject and video calls return a result with `status: 'failed'`.

### Agent Communication

Direct agent-to-agent messaging:

```typescript
import { sendToAgent, requestFromAgent, initiateHandoff } from 'digital-workers'

await sendToAgent(targetAgent, { type: 'task', payload: data })
const response = await requestFromAgent(agent, query, { timeout: 5000 })
await initiateHandoff(fromAgent, toAgent, context)
```

## Worker Service

`digital-workers/worker` stores workers, messages and coordination tasks in a
`WorkerStateDO` Durable Object. Each tenant, environment, namespace, branch and variant
has its own object.

`DigitalWorkersService` serves one scope, read from the `WORKER_SCOPE` variable. It refuses
connections until both the scope and the binding are configured. Callers cannot choose a
scope.

```jsonc
// wrangler.jsonc
"durable_objects": {
  "bindings": [{ "name": "WORKER_STATE", "class_name": "WorkerStateDO" }]
},
"migrations": [{ "tag": "v1", "new_sqlite_classes": ["WorkerStateDO"] }],
"vars": {
  "WORKER_SCOPE": { "tenant": "acme", "env": "live", "ns": "shop", "branch": "main", "variant": "control" }
}
```

A host with several tenants authenticates each caller and constructs the service with that
caller's grant. The scope is fixed for the connection. `authorize` runs before every
operation, so revoking access also stops connections that are already open.

```typescript
import { DigitalWorkersServiceCore } from 'digital-workers/worker'

const session = await authenticate(request)
const service = new DigitalWorkersServiceCore(env, {
  scope: session.scope, // from the verified session, never from request input
  authorize: () => sessions.isActive(session.id),
})
```

Everyone with access to a scope can read and terminate all of its workers.

## Type Reference

Key exports:

- `Worker`, `Team`, `WorkerRef` - Core interfaces
- `Contacts`, `ContactChannel` - Communication configuration
- `NotifyResult`, `AskResult`, `ApprovalResult`, `DecideResult`, `DoResult` - Action results
- `CapabilityTier`, `CapabilityProfile` - Agent capability levels
- `LoadBalancer`, `EscalationEngine` - Advanced orchestration

## Related Packages

- **autonomous-agents** - Implements `Worker` for AI agents with goals, metrics, and autonomous decision-making
- **human-in-the-loop** - Implements `Worker` for humans with approval workflows, notifications, and escalation
- **ai-workflows** - Uses `digital-workers` to orchestrate work execution with durable, event-driven workflows
- **services-as-software** - External service integration (crosses company boundaries, unlike workers)
