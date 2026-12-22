# org.ai

![Stability: Experimental](https://img.shields.io/badge/stability-experimental-red)

**Types for AI-powered organizations, re-exported from [`@org.ai/types`](../types).**

> This package is not published from this repository. `org.ai` on npm is a different package, from
> the [org.ai](https://github.com/dot-org-ai/org.ai) repository. Install `@org.ai/types` for the
> types and functions below.

## Package Relationship

```
@org.ai/types (published)
├── Foundation types: Thing, Worker, Agent, Human, Tool, Event, Noun, Verb, ...
├── Organizational types: Role, Team, Goal, KPI, OKR
└── Progress helpers: calculateProgress, isOnTrack, ...

org.ai (this repository only)
├── Re-exports all of @org.ai/types
└── Adds org.ai/identity
```

## Usage

### Import Types

```typescript
import type {
  // Foundation types
  Thing,
  Worker,
  Agent,
  Human,
  Tool,
  Event,
  Noun,
  Verb,
  Startup,
  ICP,
  LeanCanvas,
  StoryBrand,

  // Organizational types
  Role,
  Team,
  Goal,
  KPI,
  OKR,
} from 'org.ai'
```

### Type Guards and Factory Functions

```typescript
import {
  // Type guards
  isWorker,
  isAgent,
  isHuman,
  isTool,
  isRole,
  isTeam,
  isGoal,
  isKPI,
  isOKR,

  // Factory functions
  createAgent,
  createHuman,
  createRole,
  createTeam,
} from 'org.ai'

// Runtime type checking
if (isAgent(worker)) {
  console.log(worker.model, worker.autonomous)
}

// Create typed entities
const agent = createAgent({
  model: 'claude-3-opus',
  autonomous: true,
  name: 'ResearchAgent',
})
```

## Foundation Types (from @org.ai/types)

### Thing

The base entity type with URL-based identity:

```typescript
interface Thing {
  $id: string          // Fully qualified URL (unique identity)
  $type: string        // Noun URL (schema reference)
  name?: string        // Human-readable name
  data?: Record<string, unknown>
  visibility?: 'public' | 'unlisted' | 'org' | 'user'
  relationships?: Record<string, Thing | Thing[]>
  references?: Record<string, Thing | Thing[]>
  createdAt?: Date
  updatedAt?: Date
  deletedAt?: Date
}
```

### Worker Types

Workers represent entities that can execute work:

```typescript
// Base worker interface
interface WorkerType extends Thing {
  status: 'idle' | 'working' | 'paused' | 'offline'
  capabilities?: string[]
  currentTask?: string
}

// AI Agent - executes work autonomously
interface AgentType extends WorkerType {
  model: string
  autonomous: boolean
  provider?: string
  systemPrompt?: string
  temperature?: number
  maxTokens?: number
  tools?: string[]
}

// Human Worker
interface HumanType extends WorkerType {
  email?: string
  role?: string
  department?: string
  manager?: string
  timezone?: string
  availability?: { ... }
}
```

### Event Types (5W+H)

Events follow the 5W+H framework:

```typescript
interface Event {
  $id: string
  $type: string
  what: EventWhat   // What happened
  who: EventWho     // Who did it
  when: EventWhen   // When it happened
  where?: EventWhere // Where it happened
  why?: EventWhy    // Why it happened
  how?: EventHow    // How it happened
}
```

## Organizational Types (from @org.ai/types)

### Role

Defines job roles and responsibilities:

```typescript
interface Role {
  name: string
  description?: string
  responsibilities?: string[]
  skills?: string[]
  workerType?: 'human' | 'agent' | 'any'
}
```

### Team

Team structures with members and channels:

```typescript
interface Team {
  name: string
  description?: string
  members: TeamMember[]
  lead?: TeamLead
  channels?: Channel[]
}
```

### Goal

Goal tracking with status and priority:

```typescript
interface Goal {
  id: string
  description: string
  status: 'not_started' | 'in_progress' | 'completed' | 'blocked'
  category?: 'growth' | 'efficiency' | 'quality' | 'innovation'
  priority?: 'low' | 'medium' | 'high' | 'critical'
  target?: number | string
  current?: number | string
  dueDate?: Date
}
```

### KPI

Key Performance Indicators with trends and history:

```typescript
interface KPI {
  name: string
  value: number
  target: number
  unit?: string
  category?: 'financial' | 'customer' | 'operational' | 'growth'
  trend?: 'up' | 'down' | 'stable'
  frequency?: 'daily' | 'weekly' | 'monthly' | 'quarterly'
  history?: KPIHistoryEntry[]
}
```

### OKR

Objectives and Key Results:

```typescript
interface OKR {
  objective: string
  description?: string
  keyResults: KeyResult[]
  status?: 'on_track' | 'at_risk' | 'off_track' | 'achieved'
  owner?: string
  period?: string
}

interface KeyResult {
  description: string
  target: number
  current: number
  unit?: string
  status?: 'not_started' | 'in_progress' | 'achieved' | 'missed'
}
```

## Subpath Exports

For specific use cases, subpath exports are available:

```typescript
// Organizational types only
import type { Role, Team } from 'org.ai/types'

// Progress helpers only
import { calculateProgress } from 'org.ai/utils'

// Identity utilities
import { wrap, denialResponse, AuthBrokerImpl } from 'org.ai/identity'
```

## Part of the AI Primitives Ecosystem

`org.ai` provides types for the entire ecosystem:

- [ai-functions](../ai-functions) - AI function primitives
- [ai-workflows](../ai-workflows) - Workflow orchestration
- [ai-database](../ai-database) - AI-native database
- [autonomous-agents](../autonomous-agents) - Agent primitives
- [digital-workers](../digital-workers) - Worker abstraction
- [business-as-code](../business-as-code) - Business logic

For runtime functionality, use the individual packages or the `ai-primitives` umbrella package.

## License

MIT
