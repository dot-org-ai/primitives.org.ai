# human-in-the-loop

![Stability: Alpha](https://img.shields.io/badge/stability-alpha-orange)

Primitives for integrating human oversight and intervention in AI workflows. Implements the digital-workers interface for humans operating within a company boundary.

## Overview

This package provides a comprehensive toolkit for human-in-the-loop (HITL) workflows, enabling seamless integration of human judgment, approval, and intervention points in automated AI systems.

**Key Features:**

- 🎯 **Approval Workflows** - Multi-step approval gates with escalation
- ❓ **Question & Answer** - Ask humans for information or guidance
- 📋 **Task Assignment** - Delegate tasks that require human judgment
- 🔀 **Decision Points** - Request human decisions between options
- 👀 **Review Processes** - Code, content, design, and data reviews
- 📬 **Notifications** - Multi-channel notifications (Slack, email, SMS, web)
- 👥 **Role & Team Management** - Define roles, teams, and capabilities
- 📊 **Goals & OKRs** - Track objectives, KPIs, and key results
- ⏰ **Timeouts & Escalation** - Automatic escalation on timeout
- 🔄 **Review Queues** - Organize and prioritize pending requests

## Installation

```bash
pnpm add human-in-the-loop
```

## Quick Start

```typescript
import { Human, approve } from 'human-in-the-loop'

// Create a Human-in-the-loop manager
const human = Human({
  defaultTimeout: 3600000, // 1 hour
  autoEscalate: true,
})

// Request approval
const result = await approve({
  title: 'Deploy to production',
  description: 'Approve deployment of v2.0.0',
  subject: 'Production Deployment',
  input: { version: '2.0.0' },
  assignee: 'tech-lead@example.com',
  priority: 'high',
})

if (result.approved) {
  await deploy()
}
```

**The library itself tells nobody about a request.** `approve()`, `ask()`, `do()`, `decide()` and `review()` store it and wait until somebody answers with `human.completeRequest()`. Without a `timeout` they can wait for ever. Tell the assignee with `onRequest`, show the open requests with `human.getQueue()`, or use [`digital-workers`](#human-as-worker-target).

```typescript
const human = Human({
  // Your function. It is called once for each stored request
  onRequest: (request) => sendToSlack(request.assignee, `${request.title} (${request.id})`),
})
```

If `onRequest` throws or rejects, the request stays open, because somebody can still find it in the queue. The error goes to `console.error`. If the request then times out, it is the `cause` of that error. To retry, catch it in your function. `onRequest` belongs to one `Human()`: the functions that you import directly, such as `approve`, do not call it. It is not called again after an escalation.

Your function gets a copy of the request, so that changes to it do not reach the stored one. Functions and instances of classes in it are not copied: they are the same ones as in the request.

## API Reference

### Core Functions

#### `Human(options?)`

Create a Human-in-the-loop manager instance.

```typescript
const human = Human({
  defaultTimeout: 3600000, // Default timeout in ms
  defaultPriority: 'normal', // Default priority level
  autoEscalate: true, // Auto-escalate on timeout
  escalationPolicies: [...], // Escalation policies
  store: customStore, // Custom storage backend
  onRequest: tellAssignee, // Called with each stored request
})
```

Timeouts are in milliseconds. For a request, `Infinity` means no limit, and `0` or no `timeout` means `defaultTimeout`, which has no limit unless you set one. A negative number or `NaN` is refused.

#### `approve(params)`

Request approval from a human.

```typescript
const result = await approve({
  title: 'Expense Approval',
  description: 'Approve employee expense claim',
  subject: 'Expense Claim #1234',
  input: { amount: 150, category: 'Travel' },
  assignee: 'manager@example.com',
  priority: 'normal',
  timeout: 86400000, // 24 hours
  escalatesTo: 'director@example.com',
})

// result: { approved: boolean, comments?: string, conditions?: string[] }
```

#### `ask(params)`

Ask a question to a human.

```typescript
const answer = await ask({
  title: 'Product naming',
  question: 'What should we name the new feature?',
  context: { feature: 'AI Assistant' },
  assignee: 'product-manager@example.com',
  suggestions: ['CodeMate', 'DevAssist', 'AIHelper'],
})

// answer: string
```

#### `do(params)`

Request a human to perform a task (implements digital-workers interface).

```typescript
const result = await do({
  title: 'Review code',
  instructions: 'Review the PR and provide feedback',
  input: { prUrl: 'https://github.com/...' },
  assignee: 'senior-dev@example.com',
  estimatedEffort: '30 minutes',
})

// result: TOutput (task-specific)
```

#### `decide(params)`

Request a human to make a decision.

```typescript
const strategy = await decide({
  title: 'Deployment strategy',
  options: ['blue-green', 'canary', 'rolling'],
  context: { risk: 'high', users: 100000 },
  criteria: ['Minimize risk', 'Fast rollback'],
  assignee: 'devops-lead@example.com',
})

// strategy: 'blue-green' | 'canary' | 'rolling'
```

#### `generate(params)`

Request content generation from a human (specialized form of `do()`).

```typescript
const content = await generate({
  title: 'Write blog post',
  instructions: 'Write about our new AI features',
  input: { topic: 'AI Assistant', targetAudience: 'developers' },
  assignee: 'content-writer@example.com',
})

// content: string
```

#### `is(params)`

Request validation/type checking from a human.

```typescript
const valid = await is({
  title: 'Validate data',
  question: 'Is this user data valid and complete?',
  input: userData,
  assignee: 'data-specialist@example.com',
})

// valid: boolean
```

#### `notify(params)`

Deprecated. This makes the record of a notification, and **sends and stores nothing**: `sent` in the result is `false`. To tell somebody something, use `notify()` of `digital-workers`, as in [Human as Worker Target](#human-as-worker-target).

```typescript
await notify({
  type: 'info', // 'info' | 'warning' | 'error' | 'success'
  title: 'Deployment complete',
  message: 'Version 2.0.0 deployed successfully',
  recipient: 'team@example.com',
  channels: ['slack', 'email'], // Optional
  priority: 'normal',
})
```

### Role & Team Management

#### `defineRole(definition)`

Define a human role.

```typescript
const techLead = defineRole({
  id: 'tech-lead',
  name: 'Tech Lead',
  description: 'Technical leadership',
  skills: ['approve-prs', 'deploy-prod'],
  escalateTo: 'engineering-manager',
})
```

#### `defineTeam(definition)`

Define a team.

```typescript
const engineering = defineTeam({
  id: 'engineering',
  name: 'Engineering Team',
  members: [
    { id: 'alice', name: 'Alice', type: 'human' },
    { id: 'bob', name: 'Bob', type: 'human' },
  ],
  lead: { id: 'alice', name: 'Alice', type: 'human' },
})
```

#### `registerHuman(human)`

Register a human worker.

```typescript
const alice = registerHuman({
  id: 'alice',
  name: 'Alice Smith',
  email: 'alice@example.com',
  roles: ['tech-lead'],
  teams: ['engineering'],
  channels: {
    slack: 'U012AB3CD', // The Slack user ID. A name such as @alice does not work.
    email: 'alice@example.com',
  },
})
```

### Goals & Performance Tracking

#### `defineGoals(goals)`

Define goals for a team or individual. This and the two functions below return what you give, and store nothing.

```typescript
const q1Goals = defineGoals([
  {
    id: 'launch-v2',
    name: 'Launch v2.0',
    description: 'Release v2.0 to all customers',
    target: 100,
    progress: 0,
    status: 'not-started',
    targetDate: new Date('2024-03-31'),
  },
])
```

#### `kpis(kpi)`

Track Key Performance Indicators.

```typescript
kpis({
  id: 'response-time',
  name: 'API Response Time',
  value: 120,
  target: 100,
  unit: 'ms',
  trend: 'down',
})
```

#### `okrs(okr)`

Define Objectives and Key Results.

```typescript
okrs({
  id: 'q1-2024-growth',
  objective: 'Accelerate user growth',
  keyResults: [
    {
      description: 'Increase active users by 50%',
      progress: 0.3,
      current: 13000,
      target: 15000,
    },
  ],
  period: 'Q1 2024',
  owner: 'ceo@example.com',
})
```

## Advanced Usage

### Custom Store Implementation

Implement a custom storage backend:

```typescript
import { HumanStore } from 'human-in-the-loop'

class DatabaseHumanStore implements HumanStore {
  async create(request) {
    // Save to database
  }

  async get(id) {
    // Fetch from database
  }

  async update(id, updates) {
    // Update in database
  }

  async complete(id, response) {
    // Complete request
  }

  async reject(id, reason) {
    // Reject request
  }

  async escalate(id, to) {
    // Escalate request
  }

  async cancel(id) {
    // Cancel request
  }

  async list(filters, limit) {
    // List requests with filters
  }
}

const human = Human({
  store: new DatabaseHumanStore(),
})
```

### Escalation Policies

Define automatic escalation policies:

```typescript
const human = Human({
  autoEscalate: true,
  escalationPolicies: [
    {
      id: 'critical-approval',
      name: 'Critical Approval Policy',
      conditions: {
        timeout: 1800000, // 30 minutes
        minPriority: 'critical',
      },
      escalationPath: [
        {
          assignee: 'tech-lead',
          afterMs: 1800000, // 30 minutes
          notifyVia: ['slack', 'sms'],
        },
        {
          assignee: 'engineering-manager',
          afterMs: 3600000, // 1 hour
          notifyVia: ['slack', 'email', 'sms'],
        },
      ],
    },
  ],
})
```

### Approval Workflows

Create multi-step approval workflows:

```typescript
const workflow = human.createWorkflow({
  id: 'prod-deployment-workflow',
  name: 'Production Deployment Workflow',
  steps: [
    {
      name: 'Code Review',
      role: 'engineer',
      approvers: ['bob'],
      requireAll: true,
    },
    {
      name: 'Security Review',
      role: 'security-engineer',
      approvers: ['security-team'],
      requireAll: false, // Any one approver
    },
    {
      name: 'Tech Lead Approval',
      role: 'tech-lead',
      approvers: ['alice'],
      requireAll: true,
    },
  ],
})
```

### Review Queues

Organize and prioritize pending requests:

```typescript
const queue = await human.getQueue({
  name: 'High Priority Queue',
  description: 'All high priority pending requests',
  filters: {
    status: ['pending', 'in_progress'],
    priority: ['high', 'critical'],
  },
  sortBy: 'priority',
  sortDirection: 'desc',
  limit: 10,
})

console.log(`Queue: ${queue.name}`)
console.log(`Items: ${queue.items.length}`)

for (const item of queue.items) {
  console.log(`- ${item.title} (${item.priority})`)
}
```

### Request Management

Manually manage requests:

```typescript
// Get a request
const request = await human.getRequest('req_123')

// `user` is the person your application has signed in
const answer = { respondedBy: user.email }

// Complete with response
await human.completeRequest('req_123', { approved: true, comments: 'Looks good!' }, answer)

// Reject
await human.rejectRequest('req_123', 'Not ready yet', answer)

// Escalate
await human.escalateRequest('req_123', 'manager@example.com')

// Cancel
await human.cancelRequest('req_123')
```

**Pass `respondedBy` with every answer.** The answer is then refused unless `respondedBy` is exactly the current `assignee`, or one of them. A request that has only a `role` or `team` has no assignee, so nobody can answer it with `respondedBy` until you escalate it to a person. Without `respondedBy`, the library cannot tell who answers: anyone who can reach your code can, including the person who was asked before an escalation.

`escalateRequest()` throws when the request is completed, rejected or cancelled. A request that has only timed out can be escalated, which starts its timeout again.

If you write your own `HumanStore`, make `complete()`, `reject()` and `escalate()` check the request in the same transaction as the write, and set `completedAt` with every decision. The `HumanStore` type lists the checks. The manager checks first, but another process can change the request in between.

## Integration with digital-workers

Human-in-the-loop implements the `Worker` interface from `digital-workers`, enabling humans to:

- Receive notifications, questions, and approval requests via Worker Actions
- Be targeted by workflow actions
- Communicate through configured contact channels

### Using Worker Actions in Workflows

```typescript
import { Workflow } from 'ai-workflows'
import { createDollar } from 'business-as-code'
import { createEmailTransport, createSlackTransport, workers } from 'digital-workers'
import type { Worker } from 'digital-workers'

// Define a human worker with contacts
const alice: Worker = {
  id: 'alice',
  name: 'Alice',
  type: 'human',
  status: 'available',
  contacts: {
    email: 'alice@company.com',
    slack: { workspace: 'company', user: 'U123' },
    phone: '+1-555-1234',
  },
}

// Without a transport, the actions throw, because nothing can reach Alice
createSlackTransport({ botToken, signingSecret }).register()
createEmailTransport({ apiKey, from: 'approvals@company.com' }).register()

const workflow = Workflow((workflow) => {
  const $ = createDollar({ workflow }).extend(workers)

  $.on.Expense.submitted<Expense>(async (expense, $) => {
    // Request approval from manager using Worker Actions
    const approval = await $.approve(
      `Expense: $${expense.amount} for ${expense.description}`,
      alice,
      { via: 'slack', timeout: 86400000 }
    )

    // Slack only takes the request. The answer comes later, to your Slack webhook.
    if (approval.pending) {
      await saveRequest(approval.pending.requestId, expense)
    } else if (approval.approved) {
      await $.notify(expense.submitter, 'Your expense has been approved!', { via: 'email' })
    }
  })

  $.on.Deployment.requested<Deployment>(async (deploy, $) => {
    // Ask human for confirmation
    const confirmed = await $.ask(
      alice,
      `Proceed with deployment of ${deploy.version} to ${deploy.env}?`,
      { schema: { proceed: 'boolean', notes: 'string' } }
    )

    if (!confirmed.pending && confirmed.answer.proceed) {
      $.send('Deployment.approved', deploy)
    }
  })
})
```

An action waits for the answer only if the worker has a `dispatch` port, such as one from `personAsWorker()` below.

### Human as Worker Target

```typescript
import { personAsWorker, registerHuman } from 'human-in-the-loop'
import { notify, ask, approve } from 'digital-workers'

// Register a human worker
const manager = registerHuman({
  id: 'manager',
  name: 'Manager',
  email: 'manager@company.com',
  roles: ['approver'],
  teams: ['finance'],
  channels: {
    slack: 'U012AB3CE', // The Slack user ID
    email: 'manager@company.com',
  },
})

// A `Human` has `channels` and no `contacts`, so make a worker of it first.
// You write the functions that wait for the answer of the person.
const managerWorker = personAsWorker(manager, {
  channelAdapter, // Delivers the message. `slackAdapter` and `emailAdapter` are stubs that only log.
  resolve: ({ item }) => waitForAnswer(item.id),
  approveResolver: ({ item }) => waitForDecision(item.id),
})

// Use digital-workers actions directly
await notify(managerWorker, 'Weekly report ready', { via: 'email' })

const answer = await ask(managerWorker, 'What is the Q2 budget?', {
  via: 'slack',
  schema: { amount: 'number', notes: 'string' },
})

const approval = await approve('Hire contractor', managerWorker, {
  via: 'slack',
  context: { role: 'Senior Developer', rate: '$150/hr' },
})
```

## Integration Examples

### With AI Workflows

```typescript
import { Human } from 'human-in-the-loop'
import { AI } from 'ai-functions'

const human = Human()
const ai = AI()

async function processWithOversight(data: unknown) {
  // AI generates initial result
  const result = await ai.analyze(data)

  // Human reviews before proceeding
  const review = await human.review({
    title: 'Review AI analysis',
    content: result,
    reviewType: 'data',
    criteria: ['Accuracy', 'Completeness', 'Bias'],
    assignee: 'data-analyst@example.com',
  })

  if (review.approved) {
    return result
  } else {
    // Request human to fix
    return await human.do({
      title: 'Fix analysis',
      instructions: review.comments,
      input: { original: result, feedback: review.changes },
      assignee: 'data-analyst@example.com',
    })
  }
}
```

### With MCP Tools

```typescript
import { createMCPServer } from '@mdxe/mcp'
import { Human } from 'human-in-the-loop'

const human = Human()

const mcpServer = createMCPServer({
  tools: {
    request_approval: {
      description: 'Request human approval',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          assignee: { type: 'string' },
        },
        required: ['title', 'description'],
      },
      handler: async (params) => {
        const result = await human.approve({
          title: params.title,
          description: params.description,
          subject: params.title,
          input: params,
          assignee: params.assignee,
        })
        return result
      },
    },
  },
})
```

## Review worker

`human-in-the-loop/worker` stores requests, decisions and feedback in a
`HumanReviewStateDO` Durable Object. Each tenant, environment, namespace,
branch and variant has its own object.

`HumanReviewWorker` serves one scope, read from the `HUMAN_REVIEW_SCOPE`
variable, and refuses connections without it. A host with several tenants
authenticates each caller and constructs the service with that caller's grant.
`authorize` runs before every operation.

```ts
import { HumanReviewServiceCore } from 'human-in-the-loop/worker'

const session = await authenticate(request)
const reviews = new HumanReviewServiceCore(env, {
  scope: session.scope, // from the verified session, never from request input
  authorize: () => sessions.isActive(session.id),
})
```

Only `approve()` and `reject()` decide a request, and both record a decision that
`getDecision()` returns. `updateStatus()` cannot complete or reject a request.

Only a current assignee can decide an assigned request. `assign()` and `escalate()`
replace the earlier reviewers and must name at least one. Anyone whom the host lets
in can decide a request that has no assignee: `role` and `team` only filter the queue.

A request that is approved, rejected, cancelled or timed out is closed: it cannot be
decided, assigned, escalated or reopened. A `timeout` in milliseconds closes it at
that time, also after an escalation.

All requests are kept unless you set the variable `HUMAN_REVIEW_RETENTION_DAYS`. Then a closed request
is deleted with its decision and feedback once it has been closed for that many days, or up to a day
later. An open request is never deleted. When you set or change the variable, it applies to a scope
from the next call to it.

- The decisions are the record of who approved what, so copy what you must keep first.
- Nobody can decide a deleted request. `getRequest()` returns `null` for it, as for an ID that never
  existed. `getDecision()` returns `null` for an open request too, so ask `getRequest()` to tell them
  apart.
- `getQueueStats()` no longer counts deleted requests.
- The value must be a number above 0, or a text with one. With any other value, every call to the scope
  fails, `approve()` too. To turn deletion off, remove the variable: `0` is an error.
- A Durable Object has one alarm. If your subclass of `HumanReviewStateDO` has an `alarm()` of its own,
  it shares the alarm with this one: call `super.alarm()` in it, and expect it to run at other times
  than those you set.

The service trusts the host to check that `decidedBy` names the authenticated person,
and to choose who may call `assign()`, `escalate()` and `updateStatus()`.

## Architecture

The package follows a clean architecture with clear separation of concerns:

```
human-in-the-loop/
├── src/
│   ├── types.ts      # Type definitions
│   ├── store.ts      # Storage implementation
│   ├── human.ts      # Core HumanManager class
│   ├── helpers.ts    # Convenience functions
│   └── index.ts      # Public exports
├── examples/
│   └── basic-usage.ts  # Usage examples
└── README.md
```

**Design Principles:**

- **Store-agnostic**: Works with any storage backend (in-memory, database, queue)
- **Channel-flexible**: Supports multiple notification channels
- **Type-safe**: Full TypeScript support with strict types
- **Extensible**: Easy to add custom workflows and policies
- **Digital Workers Interface**: Compatible with the digital-workers abstraction

## Related Packages

- **ai-functions**: Core AI primitives
- **digital-workers**: Abstract interface over AI agents and humans
- **ai-workflows**: Event-driven AI workflows
- **@mdxe/mcp**: Model Context Protocol integration

## License

MIT

## Contributing

Contributions welcome! Please see the main repository for guidelines.
