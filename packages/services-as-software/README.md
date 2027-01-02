# services-as-software

![Stability: Experimental](https://img.shields.io/badge/stability-experimental-red)

Primitives for building AI-powered services that operate as software. Services are a superset of digital-workers with a payment/business overlay, capable of crossing company/business boundaries.

## Installation

```bash
pnpm add services-as-software
```

## Quick Start

```typescript
import { Service, POST, GET } from 'services-as-software'

// Define a service
const translationService = Service({
  name: 'translation-service',
  version: '1.0.0',
  description: 'AI-powered translation service',

  // Pricing configuration
  pricing: {
    model: 'per-use',
    pricePerUnit: 0.01,
    currency: 'USD',
  },

  // Service endpoints
  endpoints: [
    POST({
      name: 'translate',
      path: '/translate',
      handler: async (input) => {
        return {
          translatedText: `Translated: ${input.text}`,
          confidence: 0.95,
        }
      },
    }),
  ],
})

// Use the service
const result = await translationService.call('translate', {
  text: 'Hello, world!',
  to: 'es',
})
```

## Core Primitives

### Service Creation

- **`Service(definition)`** - Define a service with endpoints, pricing, and business logic
- **`Endpoint(config)`** - Create a service endpoint
- **`POST()`, `GET()`, `PUT()`, `DELETE()`, `PATCH()`** - HTTP method helpers

### Client & Providers

- **`Client(config)`** - Connect to a remote service
- **`Provider(config)`** - Manage multiple services
- **`providers.aws()`, `providers.gcp()`, `providers.azure()`** - Pre-configured cloud providers

### Service Operations

- **`ask()`** - Ask a question helper
- **`deliver()`** - Deliver results helper
- **`do()`** - Execute a task helper
- **`every()`** - Scheduled recurring tasks helper
- **`generate()`** - Generate content helper
- **`is()`** - Type checking/validation helper
- **`notify()`** - Send notifications helper
- **`on()`** - Event handlers helper
- **`order()`** - Place an order helper
- **`queue()`** - Queue management helper
- **`quote()`** - Request a quote helper
- **`subscribe()`** - Subscription management helper

Not supported yet: a `Service` only stores the handlers that you give to `service.on()`, `service.every()` and `service.queue()`. Nothing runs them, and each of the three warns about that once per service. `service.asRPC()` throws. `service.asAPI()` returns the `method`, `path` and `handler` of each endpoint, for your own router.

### Business Metrics

- **`entitlements()`** - Access entitlements helper
- **`kpis()`** - Key performance indicators helper
- **`okrs()`** - Objectives and key results helper
- **`Plan()`** - Create subscription plans
- **`KPI()`** - Define KPIs
- **`OKR()`** - Define OKRs

## Examples

### Creating a Service

```typescript
import { Service, Endpoint, POST } from 'services-as-software'

const service = Service({
  name: 'my-service',
  version: '1.0.0',

  // Pricing
  pricing: {
    model: 'subscription',
    basePrice: 49.99,
    currency: 'USD',
    interval: 'monthly',
  },

  // Endpoints
  endpoints: [
    POST({
      name: 'process',
      handler: async (input, context) => {
        // Your logic here
        return { processed: true }
      },
    }),
  ],

  // Subscription plans
  plans: [
    {
      id: 'pro',
      name: 'Pro Plan',
      pricing: { model: 'subscription', basePrice: 49.99, currency: 'USD', interval: 'monthly' },
      entitlements: ['api-access', 'priority-support'],
      features: ['Unlimited API calls', '24/7 support'],
    },
  ],

  // KPIs
  kpis: [
    {
      id: 'daily-requests',
      name: 'Daily Requests',
      calculate: async () => 1000,
      target: 1500,
    },
  ],
})
```

### Using a Client

```typescript
import { Client } from 'services-as-software'

const client = Client({
  url: 'https://api.example.com/service',
  auth: {
    type: 'api-key',
    credentials: { apiKey: 'your-key' },
  },
})

const result = await client.do('translate', { text: 'Hello', to: 'es' })
```

### Using Providers

```typescript
import { providers } from 'services-as-software'

const aws = providers.aws({
  accessKeyId: 'key',
  secretAccessKey: 'secret',
  region: 'us-east-1',
})

const translate = aws.service('translate')
const result = await translate.do('translate', { text: 'Hello', to: 'es' })
```

## Sign-off by a person

In the `./v3` API, an agentic step with `mode: 'manual'`, `mode: 'supervised'` or
`signOff: 'human'` needs the approval of a person, and so does any agentic, code
or generative step with an `oversight` in one of these modes. A `Human` step with
the `rationale` `'approval'` or `'regulatory'` asks in the same way for what it
got. The invocation waits for the answer:

```typescript
const handle = service.invoke(input, { clarificationTimeout: 24 * 60 * 60 * 1000 })
for await (const event of handle.events) {
  if (event.kind !== 'clarification-needed') continue
  const { id: requestId, question, choices, output } = event.request
  // `askPerson` is yours. It returns one of the choices: 'approve' or 'reject'.
  const choice = await askPerson(question, choices, output)
  await handle.clarify({ requestId, choice })
}
```

- Nothing is delivered without `'approve'`. The invocation fails after
  `'reject'`, without an answer in time (30 seconds by default), and if nobody
  reads `handle.events` within five seconds after the question.
- A question stays open when its reader leaves. A new loop over `handle.events`
  gets it first. With `clarificationTimeout: 0` it waits until somebody answers
  or calls `handle.cancel()`.
- `output` is a copy, and what was approved is delivered, whatever changes later.
  So it must be plain data, without functions or instances of classes.
- A `Human` step with another `rationale` has no `choices`, but
  `refuseWith: 'reject'`. Offer that too: any other answer, such as `'no'`, is
  taken as the work of the person.
- The step has done its work by then. A refusal does not undo what its tools did,
  and `costUsd` of the `cost-incurred` event still reports the cost of the model.
- The wait does not survive a restart, and this package does not check who answers.
- `verify()` needs `onClarification` to answer for such a service.

## Check one delivered result

Use `verifyDelivery` from `services-as-software/v3` when a buyer needs to check
the actual output of a run. The separate `service.verify()` fixture API lets a
test supply its own output.

```typescript
import { SchemaMatch } from 'business-as-code/finance'
import { verifyDelivery } from 'services-as-software/v3'

const delivery = {
  assignmentRef: task.id,
  assignee: task.assignment.worker.id,
  termsRef: service.outcomeContract.$id,
  revision: '2',
}
const handle = service.invoke(input, { delivery })
const output = await handle.result
const subject = { ...delivery, serviceRef: service.$id, invocationRef: handle.id }
// The host stores the subject with the request. It authenticates the returned decision.
const decision = await askEditor(subject, output)
const result = await verifyDelivery(handle, {
  current: await readCurrentAssignment(task.id),
  predicate: SchemaMatch(buyerSchema),
  review: { reviewer: 'person:editor', signerRole: 'editor', independent: true },
  decision,
})
```

A decision carries the original `subject`, `resolvedBy`, `signerRole` and `verb`.
Only `approve` counts. The optional `evidence` carries its own `subject` alongside
rubric scores, unmet requirements or a panel verdict. Each check uses a private
copy of the plain-data output. The service output schema, outcome and buyer
predicate must all pass. Each external verifier receives separate copies of
its plain-data specification, output and evidence. A check for unmet
requirements needs a list, including an explicit empty list when none remain.
For a configured panel, supply its actual verdict with `panelRef` set to the
panel ID. A skipped agent sign-off blocks verification.

Keep the original handle in this process. A pass returns a copy of the checked
output and its subject. The invocation stays `DELIVERED`. The host must authenticate
principals and evidence, authorize reviewers, and compare the returned subject
to current work atomically before accepting it. Verification grants no payment
authority. See the [standalone buyer example](../../verification/method/README.md).

## Service disputes

In the `./v3` API, `handle.dispute(reason)` moves a delivered invocation to
`ESCALATED_TO_HUMAN_REVIEW`, where it waits. Closing it takes a ruling from a
reviewer who is not the buyer, seller, caller or service.

```typescript
import {
  AiDatabaseDisputeRepo,
  completeDisputeRemedy,
  configureDisputeAuthority,
  configureDisputeRepo,
  decideDispute,
  loadDispute,
} from 'services-as-software/v3'

// At startup. Spread DisputeRepoSchema into the DB() schema.
configureDisputeRepo(new AiDatabaseDisputeRepo(db))
configureDisputeAuthority({ authorizeDecision, confirmRemedy })

// In any process, once the host has authenticated the reviewer.
const { reviews } = await loadDispute(invocationId)
await decideDispute(invocationId, {
  reviewRef: reviews.at(-1).$id,
  decidedBy: 'worker:arbiter',
  evidence: ['doc:invoice', 'doc:delivery-log'],
  rationale: 'The invoice shows a double charge.',
  remedy: { kind: 'refund', amount: { amount: 4000n, currency: 'USD' } },
})
await completeDisputeRemedy(invocationId, 'refund:1')
```

- `no-refund` moves the invocation to `CLOSED`. A refund moves it to `REFUNDED`
  once `confirmRemedy` accepts the receipt. This package does not pay refunds.
- A refund needs a `refundContract` and cannot exceed the outcome contract's
  amount. Both are fixed when the service is invoked.
- A review lasts 14 days, or `oversight.maxDwell.ESCALATED_TO_HUMAN_REVIEW` up to
  30 days. After that the invocation returns to `DISPUTED`, and
  `escalateDispute` requests a new review.
- Without a configured authority, no ruling is accepted. The default repository
  is process-local, so configure a durable one to keep disputes across restarts.

## Features

- **Type-safe** - Full TypeScript support with comprehensive types
- **Pricing Models** - Support for free, fixed, per-use, subscription, tiered, and custom pricing
- **Authentication** - Built-in support for API keys, OAuth, JWT, and Basic auth
- **Rate Limiting** - Endpoint-level rate limiting configuration
- **Usage Tracking** - Track service usage for billing and analytics
- **Subscription Management** - Built-in subscription and entitlement support
- **Business Metrics** - KPIs and OKRs for monitoring service health
- **Event System** - Register event handlers for service events
- **Scheduled Tasks** - Cron-based recurring task support
- **Multi-Provider** - Connect to AWS, GCP, Azure, and custom providers

## Entity Definitions (Nouns)

This package provides comprehensive entity definitions for AI-delivered productized services, following the Noun pattern from `ai-database`. Each entity includes properties, relationships, actions, and events.

### Entity Categories

| Category | Entities |
|----------|----------|
| **Services** | ProductizedService, ServiceOffering, ServicePlan, ServiceInstance, ServiceExecution |
| **Delivery** | AgentDelivery, AutonomyLevel, EscalationRule, ConfidenceThreshold, HumanHandoff, QualityGate |
| **Billing** | ServiceQuote, ServiceOrder, ServiceSubscription, Usage, Invoice, Payment |
| **Operations** | SLA, SLO, ServiceIncident, SupportTicket, ServiceFeedback, ServiceMetric |
| **Customers** | ServiceCustomer, ServiceEntitlement, CustomerUsage, CustomerSegment |
| **Orchestration** | ServiceWorkflow, WorkflowStep, ServiceTask, ServiceQueue, ServiceWorker |

### Using Entity Definitions

```typescript
import {
  ProductizedService,
  AgentDelivery,
  EscalationRule,
  ServiceEntities,
  DeliveryEntities,
} from 'services-as-software'

// Access individual entities
console.log(ProductizedService.singular)  // 'productized-service'
console.log(ProductizedService.actions)   // ['create', 'update', 'publish', 'execute', ...]

// Access entity collections
const allServices = ServiceEntities
const allDelivery = DeliveryEntities
```

### AI Delivery Entities

The delivery entities capture the key semantics of AI-delivered services:

```typescript
const AgentDelivery: Noun = {
  singular: 'agent-delivery',
  plural: 'agent-deliveries',
  description: 'AI agent configuration for autonomous service delivery',

  properties: {
    name: { type: 'string', description: 'Agent name' },
    model: { type: 'string', description: 'AI model identifier' },
    autonomyLevel: {
      type: 'string',
      examples: ['full', 'supervised', 'assisted', 'advisory']
    },
    confidenceThreshold: {
      type: 'number',
      description: 'Min confidence for autonomous action (0-1)'
    },
    escalationTriggers: {
      type: 'string',
      array: true,
      description: 'Conditions that trigger escalation'
    },
    // ... more properties
  },

  relationships: {
    service: { type: 'ProductizedService', description: 'Parent service' },
    escalationRules: { type: 'EscalationRule[]', description: 'Escalation rules' },
    qualityGates: { type: 'QualityGate[]', description: 'Quality gates' },
  },

  actions: ['create', 'update', 'activate', 'pause', 'train', 'evaluate', 'escalate'],
  events: ['created', 'updated', 'activated', 'paused', 'trained', 'evaluated', 'escalated'],
}
```

### Productized Service Entity

```typescript
const ProductizedService: Noun = {
  singular: 'productized-service',
  plural: 'productized-services',
  description: 'A service packaged and delivered as software',

  properties: {
    name: { type: 'string', description: 'Service name' },
    deliveryModel: {
      type: 'string',
      examples: ['autonomous', 'assisted', 'supervised', 'manual']
    },
    autonomyLevel: { type: 'number', description: 'AI autonomy level (1-5)' },
    confidenceThreshold: {
      type: 'number',
      description: 'Min confidence for auto-completion'
    },
    escalationPolicy: {
      type: 'string',
      examples: ['immediate', 'queue', 'scheduled', 'manual']
    },
    // ... more properties
  },

  relationships: {
    plans: { type: 'ServicePlan[]', description: 'Pricing plans' },
    agent: { type: 'AgentDelivery', description: 'AI agent for delivery' },
    sla: { type: 'SLA', description: 'Service level agreement' },
    workflows: { type: 'ServiceWorkflow[]', description: 'Service workflows' },
  },

  actions: ['create', 'update', 'publish', 'execute', 'escalate', 'complete'],
  events: ['created', 'updated', 'published', 'executed', 'escalated', 'completed'],
}
```

## Architecture

Services-as-software provides a complete framework for building and consuming services:

```
Service Definition → Service Instance → Client Access
     ↓                    ↓                  ↓
  Endpoints          Event Handlers      HTTP/RPC
  Pricing            Scheduled Tasks     Authentication
  Plans              KPIs/OKRs           Rate Limiting
```

## License

MIT
