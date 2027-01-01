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

Your workflow logic becomes tangled with _who_ does the work instead of _what_ needs to happen.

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

const workflow = Workflow((workflow) => {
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

    if (approval.pending) {
      // Slack only took the request. The decision comes later, to your Slack webhook.
      await saveRequest(approval.pending.requestId, expense)
    } else if (approval.approved) {
      await $.notify(expense.submitter, 'Your expense was approved!')
    } else {
      await $.notify(expense.submitter, 'Your expense was rejected.')
    }
  })
})
```

**Check `pending` before you treat `approved: false` as a rejection.** While a request is pending, `approved` is `false` although nobody has decided. Without that check, the `else` branch above tells somebody that they were rejected, and that message really goes out. An agent with `defaultApproved` gives that default when its model fails. Nobody decided then either: the result, also the one in the `Worker.approved` or `Worker.rejected` event, has `byDefault: true`.

`$.extend(workers)` registers the `Worker.*` handlers and adds the verbs below to `$`. Handlers receive the same extended `$`.

The verbs call the functions of [Standalone Usage](#standalone-usage), but are stricter about what they return:

- **They throw when nothing can reach the target**, so register a transport or use a worker with a `dispatch` port. A target that is only an ID has no contacts. Outside `$`, a missing transport is no error: `notify()` returns `sent: false`, and `ask()` and `approve()` return a text about it with `pending: { sent: false, reason }`.
- **On a channel, such as Slack or email, `$.ask` and `$.approve` return when the message is sent.** The result then has `pending` with the `requestId` that was sent along. There is no answer (`answer` is `undefined` and `approved` is `false`), nobody is named, and no `Worker.answered`, `Worker.approved` or `Worker.rejected` event follows. A worker with a `dispatch` port is waited for.
- **`via` names the only channels that `ask` and `approve` may use**, also outside `$`. They try a list in order until one takes the message. When each has no contact or fails, they throw, and the error names every channel with its reason. A worker with a `dispatch` port chooses its own channel.
- **`timeout` applies to each channel in `via`.** When the first one hangs, the next is tried after that time, so two channels can take twice as long.
- **One question can arrive on two channels**, because a channel that failed or hung may still deliver it. Both messages have the same `requestId`. If you keep requests in your own store, accept only the first answer.
- **A decision is always one of the `options`**, the same value that you passed. If the AI or the worker chooses something else, `decide` throws and no `Worker.decided` event follows.
- **`$.do('Worker.do', …)` needs a worker with a `do` dispatcher.** It gives the task once and does not try again.

A step that a durable workflow repeats sends its message again, with a new `requestId`. Keep the result of `$.ask` or `$.approve` before you do anything that can fail.

`$` uses the transports of the whole process. If you serve several customers, pass `transports` with every call, as [below](#transports-for-several-customers).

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
const result = await $.ask<{ priority: string }>(target, 'What priority should this be?', {
  schema: { priority: 'low | normal | high' },
})

if (result.pending) {
  console.log(`Sent as ${result.pending.requestId}, not answered yet`)
} else {
  console.log(result.answer.priority) // 'high'
}
```

### Approve - Get Sign-off

```typescript
const result = await $.approve('Deploy v2.0 to production', manager, {
  via: 'slack',
  timeout: 60_000, // For each channel to take the message, or for a worker with a dispatcher to answer
})

if (result.pending) {
  console.log(`Sent as ${result.pending.requestId}, not decided yet`)
} else if (result.approved) {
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

console.log(result.choice) // 'React'
console.log(result.reasoning) // 'React offers the best ecosystem...'
console.log(result.confidence) // 0.85. Absent when a worker decided and did not give one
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

// Simple notification. Without a transport for Slack, `sent` is false and `delivery` says why.
const { sent, delivery } = await notify(alice, 'Task completed', { via: 'slack' })

// Ask variants
await ask(alice, 'What is the status?')
await ask.ai('What is our refund policy?', { policies: [...] })
await ask.yesNo(manager, 'Should we proceed?')

// Approval variants
await approve('Deploy to production', manager)
await approve.all('Major change', [cto, vpe, securityLead])  // All must approve. May be `pending`
await approve.any('Urgent fix', [alice, bob])                // Any one can approve. `pending` while somebody still can
// Both return `approvals`: the answer of each approver, or the `requestId` that was sent to them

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

| Request sent to                                       | Who may respond                                                                                       |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A Slack user ID or an email address                   | That person                                                                                           |
| A Slack channel or a group address, with `responders` | The people in `responders`                                                                            |
| A Slack channel, without `responders`                 | Nobody for an approval, so `submitRequest()` refuses to send it. Anyone in the channel for a question |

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

Any other response returns `success: false` with a reason, and the request stays pending. `handleSlackWebhook()` verifies Slack's signature.

Offer answers to a question as buttons with `choices`, up to 5, on Slack only:

```typescript
await processor.submitRequest({
  type: 'question',
  target: 'U012AB3CD',
  content: 'When should we deploy?',
  choices: ['Now', 'Tomorrow morning'],
  transport: 'slack',
})
```

The first decision counts, and later ones return `success: false`. If several processors share your own `HumanRequestStore`, for example one per web request, **implement `updatePending()` in it**. It must check that the request is still pending and write in one step. Otherwise two of them can each record a decision.

Without `updatePending()`, the processor waits at most 30 seconds (`storeTimeoutMs`) for the store to record a decision, and then returns `success: false`. If a write had started, it refuses every other decision for that request at once until the store answers, because two could then count.

With `onTimeout`, the processor also looks for expired requests every 30 seconds (`checkIntervalMs`). If `listExpired()` takes longer than `storeTimeoutMs`, it logs that and asks again the next time. If the store fails for one request, it goes on with the others and tries that one again the next time. If your `onComplete` or `onTimeout` throws, the decision or the expiry still counts, and the callback does not run again. **Pass a `logger` to hear of such failures**, for example `createConsoleLogger()`.

### Timeouts

Timeouts are in milliseconds, in this package and in human-in-the-loop:

| Value             | Meaning                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------ |
| Left out          | The default of the option, or else no limit                                                            |
| `Infinity`        | No limit                                                                                               |
| `0`               | No limit. `submitRequest()` refuses it, because the time left until a deadline is 0 when it has passed |
| `NaN` or negative | Refused with an error                                                                                  |

If you have a date, use `approve.withDeadline(request, target, date)`. It waits no longer than that date, throws a `TimeoutError` when the date has passed, and asks nobody then. If the worker failed after the date, `cause` is its error.

The approval must be back before the date. If the store of a person from `personAsWorker()` records it in time, but its `complete()` returns after the date, you get a `TimeoutError` while the store says approved. So look in the store before you ask again, and act on the result of the call, not on the store alone.

For a delay, an interval, a grace period or a target such as `slaMs`, `0` means at once.

### Email senders

Anyone can write any address in a From header. The library sees only the parsed message, so **your code must say which domain it verified**, in `verifiedDomain`:

```typescript
// `mail` comes from your inbound mail provider, `requestId` from the request that was sent
await processor.handleWebhook('email', {
  type: 'email_reply',
  requestId,
  from: mail.headers.from, // The whole From header
  content: mail.text,
  // Only when DMARC passed: the domain that your provider checked, called header.from
  ...(mail.dmarc.result === 'pass' && { verifiedDomain: mail.dmarc.headerFrom }),
})
```

Without `verifiedDomain`, or when it is not exactly the domain in `from`, the reply neither approves, refuses nor answers. The request stays pending. `parseApprovalReply()` takes the same field, gives no decision without it and reports `senderVerified`.

- Take the result from your provider's API, or from the mail server that you run. **Do not copy it from an `Authentication-Results` header that the sender could have written.** Such a header counts only if your own server added it, and removes any that arrive under its name.
- Pass the domain that DMARC checked, if your provider reports it. It is often called `header.from`. Do not cut a domain out of the From header yourself: a header such as `"a\"" <eve@attacker.test>, "b" <ann@example.com>` is easy to misread. If your provider reports only a pass, use the domain of the one From address that the provider itself parsed.
- Refuse messages with several From headers, or several addresses in From, before you call the library. It refuses a From value that may name more than one person, but it sees only the value that you pass.
- Give a Unicode domain in the same form as in From. `bücher.example` and `xn--bcher-kva.example` do not match, and the reply is then refused.
- An SPF or DKIM pass alone is not enough. Both can pass for a domain of the attacker's choice while From shows another one. DMARC also compares that domain with the one in From, so use its result.
- DMARC proves the domain, not the person. If your provider does not stop one user from sending as another in the same domain, neither does this.
- Do not reply automatically to an unverified email. Its From address may belong to somebody else.

To let a delegate answer, or the members of a group address, name each person in `responders`. A delegate who is not listed is refused, also when they write "on behalf of" the approver. Do not list the group address itself, because anyone who can send as the group could then decide.

### Email replies

An email reply approves only when its first line holds a clear decision, such as "APPROVED", above the first sign of a quoted or forwarded message. The requester wrote the quoted text, so text below that sign can stop an approval but never give one. Ask people who reply below the quote to write their decision at the top.

Show `result.notes` to a person before you act. They hold every other line of the reply that has no quote mark, including the greeting, mail headers and signature. In an HTML reply, a quote mark is a quote element, not a typed ">". One full copy of the request is left out. A condition with unusual words is not always recognized.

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

| Primitive | Settings, in order of precedence                                          |
| --------- | ------------------------------------------------------------------------- |
| `image()` | `gatewayUrl`, `AI_GATEWAY_URL`, `IMAGE_GATEWAY_URL`                       |
| `video()` | `gatewayUrl`, `VIDEO_WORKER_URL` (complete endpoint), `VIDEO_GATEWAY_URL` |

Without a gateway, image calls reject and video calls return a result with `status: 'failed'`.

`image()` sends these keys, if they are set:

- **`OPENAI_API_KEY`** for OpenAI only: with models named `dall-e…` or `openai/…`, `image.variations()` and `image.edit()`, or when the gateway is `api.openai.com` or the host of a region, such as `eu.api.openai.com`. For all other models the gateway must supply the provider's key.
- **`AI_GATEWAY_TOKEN`** to the host of `AI_GATEWAY_URL` (at `gateway.ai.cloudflare.com` only to the same account), or to the gateway you configure if that is not set.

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

The service asks `@cf/meta/llama-3.3-70b-instruct-fp8-fast` on Workers AI. Set the variable `WORKERS_AI_MODEL` for
another model, such as `@cf/meta/llama-4-scout-17b-16e-instruct` or the small and cheap
`@cf/ibm-granite/granite-4.0-h-micro`. It must give its answer in `response`. For a model that is not named here, also
set `WORKERS_AI_CONTEXT_WINDOW` to its context window in tokens. Without it the service assumes 24,000 for the length
of an answer, so a long prompt gets a short one. It also cannot notice an answer that was cut off because the window
was full, and takes it as complete.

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
- `AgentType`, `HumanType`, `RoleType`, `TeamType`, `TaskType` - schema.org.ai entities from `@org.ai/types`
- `Contacts`, `ContactChannel` - Communication configuration
- `NotifyResult`, `AskResult`, `ApprovalResult`, `DecideResult`, `DoResult` - Action results
- `CapabilityTier`, `CapabilityProfile` - Agent capability levels
- `LoadBalancer`, `EscalationEngine` - Advanced orchestration

## Related Packages

- **autonomous-agents** - Implements `Worker` for AI agents with goals, metrics, and autonomous decision-making
- **human-in-the-loop** - Implements `Worker` for humans with approval workflows, notifications, and escalation
- **ai-workflows** - Uses `digital-workers` to orchestrate work execution with durable, event-driven workflows
- **services-as-software** - External service integration (crosses company boundaries, unlike workers)
