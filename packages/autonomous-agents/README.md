# autonomous-agents

![Stability: Beta](https://img.shields.io/badge/stability-beta-yellow)

Primitives for building and orchestrating autonomous AI agents. Implements the `digital-workers` interface for AI agents operating within a company boundary.

## Overview

Autonomous agents are AI Workers that can:

- Execute tasks and make decisions autonomously
- Work in teams with other agents and humans
- Track goals and metrics (KPIs, OKRs)
- Request approvals and interact with human oversight
- Operate within defined roles and responsibilities

## Installation

```bash
pnpm add autonomous-agents
```

## Integration with digital-workers

Autonomous agents implement the `Worker` interface from `digital-workers`, enabling them to:

- Receive notifications, questions, and approval requests
- Be targeted by Worker Actions in workflows
- Communicate through configured contact channels

```typescript
import { Agent, Role } from 'autonomous-agents'
import { agentAsWorker } from 'autonomous-agents/worker'
import { createDollar } from 'business-as-code'
import { workers } from 'digital-workers'
import { Workflow } from 'ai-workflows'

// Create an autonomous agent. As a Worker, it can be the target of actions.
const codeReviewer = agentAsWorker(
  Agent({
    name: 'Code Reviewer',
    role: Role({
      name: 'Senior Engineer',
      description: 'Reviews code for quality and security',
      skills: ['code review', 'security analysis'],
    }),
    mode: 'autonomous',
  })
)

// Use in workflows
const workflow = Workflow((workflow) => {
  const $ = createDollar({ workflow }).extend(workers)

  $.on.PR.opened<PullRequest>(async (pr, $) => {
    // Ask the AI agent to review
    const review = await $.ask(codeReviewer, `Review PR #${pr.number}: ${pr.title}`, {
      schema: { approved: 'boolean', comments: ['string'] },
    })

    if (!review.answer.approved) {
      await $.notify(pr.author, `Code review needs changes: ${review.answer.comments.join(', ')}`)
    }
  })
})
```

### Approvals by an agent

An agent decides approvals only under a policy that you give:

```typescript
const refunds = agentAsWorker(agent, {
  approvePolicy: { instructions: 'Approve only refunds under $50.' },
})
```

If the model fails or gives no verdict, `approve` throws. To get an answer anyway, set `defaultApproved` in the policy. That answer has `byDefault: true` and no `approvedBy`, because the agent did not decide.

## Creating Agents

### Basic Agent

```typescript
import { Agent, Role } from 'autonomous-agents'

const productManager = Role({
  name: 'Product Manager',
  description: 'Manages product strategy and roadmap',
  skills: ['product strategy', 'user research', 'roadmap planning'],
})

const agent = Agent({
  name: 'ProductAgent',
  role: productManager,
  mode: 'autonomous',
  goals: [{ id: 'g1', description: 'Define Q1 roadmap', target: '100%' }],
})

// Execute tasks
const result = await agent.do('Create product brief for feature X')

// Make decisions
const choice = await agent.decide(['A', 'B', 'C'], 'Which feature to prioritize?')

// Ask questions
const answer = await agent.ask('What are the top user complaints?')
```

### Supervised Agent

```typescript
const supervisedAgent = Agent({
  name: 'DeployBot',
  role: Role({
    name: 'DevOps Engineer',
    description: 'Manages deployments',
    skills: ['deployment', 'infrastructure'],
  }),
  mode: 'supervised',
  supervisor: 'alice@company.com', // Human supervisor
  requiresApproval: true,
  contacts: {
    slack: { workspace: 'company', channel: '#deployments' },
  },
})

// This opens a request and returns `pending`. It does not contact the supervisor.
// To collect a decision, use `approve` from `digital-workers`.
const approval = await supervisedAgent.approve({
  title: 'Production Deployment',
  description: 'Deploy v2.0.0 to production',
  data: { version: '2.0.0', environment: 'production' },
  priority: 'high',
})

if (approval.status === 'approved') {
  await supervisedAgent.do('Deploy application', { version: '2.0.0' })
}
```

## Agent Sessions

An `AgentSession` is one run of an agent. It is not a browser session, a login session or a visit.

```typescript
import { endAgentSession, startAgentSession } from 'autonomous-agents/session'

const session = startAgentSession({
  id: 'session-1',
  agent: 'agents/reviewer',
  startedAt: '2026-12-22T10:00:00Z',
})

endAgentSession(session, {
  status: 'completed', // or 'released', 'expired', 'revoked'
  endedAt: '2026-12-22T10:20:00Z',
  turns: 12,
  costUsd: 0.8,
})
```

`AgentSession` is also the Noun, ready for `defineNoun` in `digital-objects`.

## Teams

Create teams of agents and humans:

```typescript
import { Team, Agent, Role } from 'autonomous-agents'

const engineeringTeam = Team({
  name: 'Engineering',
  description: 'Product engineering team',
  members: [
    {
      id: 'alice',
      name: 'Alice',
      role: Role({ name: 'Tech Lead', description: 'Leads technical decisions', skills: [] }),
      type: 'human',
    },
    {
      id: 'code-reviewer',
      name: 'Code Reviewer Bot',
      role: Role({ name: 'Reviewer', description: 'Reviews code', skills: ['code review'] }),
      type: 'agent',
    },
  ],
  goals: [{ id: 'velocity', description: 'Increase velocity by 20%', target: '20%' }],
  channels: [{ id: 'slack', type: 'slack', config: { channel: '#engineering' } }],
})

// Find best team member for a task
const reviewer = findBestMemberForTask(engineeringTeam, 'code review')
```

## Goals and OKRs

Track agent goals with KPIs and OKRs:

```typescript
import { Goals, kpis, okrs } from 'autonomous-agents'

const agentGoals = Goals({
  goals: [
    {
      id: 'response-time',
      description: 'Maintain sub-5s response time',
      target: '5s',
      priority: 'high',
      successCriteria: ['95th percentile < 5s', 'No timeouts'],
    },
  ],
  strategy: 'Focus on performance optimization',
})

// Define KPIs
const performanceKPIs = kpis([
  {
    id: 'response-time',
    name: 'Response Time',
    value: 3.2,
    target: 5,
    unit: 'seconds',
    trend: 'down', // lower is better
  },
  {
    id: 'success-rate',
    name: 'Success Rate',
    value: 98.5,
    target: 99,
    unit: '%',
    trend: 'up',
  },
])

// Define OKRs
const quarterlyOKRs = okrs([
  {
    id: 'okr-1',
    objective: 'Improve agent reliability',
    keyResults: [
      { id: 'kr-1', description: 'Reduce error rate', current: 2, target: 0.5, unit: '%' },
      { id: 'kr-2', description: 'Increase uptime', current: 99.5, target: 99.9, unit: '%' },
    ],
    period: 'Q1 2024',
    status: 'active',
  },
])
```

## Action Primitives

Standalone action functions:

```typescript
import { do as doTask, ask, decide, approve, generate, is, notify } from 'autonomous-agents'

// Execute a task
const result = await doTask('Analyze customer feedback', {
  feedback: ['Great!', 'Needs work', 'Love it'],
})

// Ask a question
const answer = await ask('What are the key benefits?', { product: 'AI Assistant' })

// Make a decision
const choice = await decide(['React', 'Vue', 'Svelte'], 'Best framework for this project')

// Open a request. It returns `pending` and tells nobody, whatever the approver and channel are.
// To deliver it and collect the decision, use `approve` from `digital-workers`.
const approval = await approve({
  title: 'Budget Request',
  description: 'Request $50k for research',
  data: { amount: 50000 },
  approver: 'manager@company.com',
  channel: 'slack',
})

// Generate content
const content = await generate({
  schema: { title: 'string', body: 'string' },
  prompt: 'Write a blog post about AI',
})

// Type validation
const isValid = await is({ email: 'test@example.com' }, 'valid email address')

// Write a notification to the console. Returns { sent: false }, because it delivers nothing.
// To deliver it, use `notify` from `digital-workers`.
await notify({
  message: 'Task completed!',
  channel: 'slack',
  recipients: ['#general'],
})
```

## Role Definitions

Define agent capabilities through roles:

```typescript
import { Role, Roles, hasSkill, getPermissions } from 'autonomous-agents'

// Create a role
const securityAnalyst = Role({
  name: 'Security Analyst',
  description: 'Analyzes code for security vulnerabilities',
  skills: ['security analysis', 'code review', 'vulnerability assessment'],
  permissions: ['read-code', 'create-issues', 'request-changes'],
})

// Check capabilities
if (hasSkill(securityAnalyst, 'security analysis')) {
  // Assign security review
}

// Common roles
const { ProductManager, SoftwareEngineer, DataAnalyst } = Roles
```

## Agent Service

`autonomous-agents/worker` stores agents, with their goals, plans and memory, in an
`AgentStateDO` Durable Object. Each tenant, environment, namespace, branch and variant
has its own object.

`AgentService` serves one scope, read from the `AGENT_SCOPE` variable. It refuses
connections until both the scope and the binding are configured. Callers cannot choose a
scope.

```jsonc
// wrangler.jsonc
"durable_objects": {
  "bindings": [{ "name": "AGENT_STATE", "class_name": "AgentStateDO" }]
},
"migrations": [{ "tag": "v1", "new_sqlite_classes": ["AgentStateDO"] }],
"vars": {
  "AGENT_SCOPE": { "tenant": "acme", "env": "live", "ns": "shop", "branch": "main", "variant": "control" }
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
operation, and again when a model has answered, so revoking access also stops connections
that are already open.

```typescript
import { AgentServiceCore } from 'autonomous-agents/worker'

const session = await authenticate(request)
const service = new AgentServiceCore(env, {
  scope: session.scope, // from the verified session, never from request input
  authorize: () => sessions.isActive(session.id),
})
```

`execute()` can only `think` and `reason`, and needs the `AI` binding for that. An agent here
stores the description of a tool but no code, so a tool, and a plan step with any other
action, ends with the status `failure` and an `error`. `coordinate()` then has the status
`failed`, with the reason for each agent in `errors`. It throws without agents, and for an
unknown type.

`execute()`, `executeStep()` and `executePlan()` run in the Worker of the session, and may take as
long as that Worker lives. When it gives no sign of life for 60 s, or up to about two minutes if the
object itself was away, the object ends the run: the agent is `idle` again, and the step and the
plan are `failed`, with the reason in the `result` of the step. It repeats nothing. The object uses
its alarm for this, so a subclass with an `alarm()` of its own must also call `super.alarm()`. The
object has only one alarm, and a run sets it to an earlier time. So `alarm()` of a subclass can run
before its time, and must set its own alarm again if it still needs one.

Everyone with access to a scope can read, change and terminate all of its agents. One agent
can hold up to 2 MB, including its memory and plan.

## Type Reference

Key types exported:

- `Agent` / `AgentType` - Agent interface and configuration
- `AgentConfig` - Agent configuration options
- `AgentMode` - 'autonomous' | 'supervised' | 'manual'
- `Role` / `RoleType` - Role definitions
- `Team` / `TeamType` - Team composition
- `Goal` - Goal definitions
- `KPI` - Key Performance Indicators
- `OKR` - Objectives and Key Results
- `ApprovalRequest` / `ApprovalResult` - Approval workflow types

## Related Packages

- `digital-workers` - Common Worker interface for agents and humans
- `ai-workflows` - Event-driven workflow engine
- `human-in-the-loop` - Human oversight patterns
- `ai-functions` - AI function primitives
