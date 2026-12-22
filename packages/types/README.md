# @org.ai/types

![Stability: Experimental](https://img.shields.io/badge/stability-experimental-red)

**Shared types for the AI primitives packages, with their type guards, factories and schemas.**

## Installation

```bash
npm install @org.ai/types
```

Do not install `org.ai` for these types: on npm it is a different package.

## Foundation Types

This package provides the core type definitions:

### Entity Types
- `Thing`, `ThingDO` - Base entity types with URL-based identity
- `Things`, `ThingsDO`, `Collection` - Collection types
- `Noun`, `Verb`, `StandardVerbs` - Schema types

### Worker Types
- `WorkerType` - Base worker interface
- `AgentType` - AI agent with model, autonomy settings
- `HumanType` - Human worker with role, department, availability

### Event Types (5W+H)
- `Event` - Full event with all dimensions
- `EventWhat`, `EventWho`, `EventWhen`, `EventWhere`, `EventWhy`, `EventHow`

### Tool Types
- `ToolType` - Tool definition
- `ToolParameterType`, `ToolInputType`, `ToolOutputType`
- `ExecutableToolType`, `ValidatableToolType`
- `ToolsType`, `ToolboxType`

### Business Framework Types
- `LeanCanvasType` - 9-box business model canvas
- `StoryBrandType` - 7-part narrative framework
- `FounderType` - Founding team member
- `StartupType` - Startup with lifecycle stages
- `ICPType` - Ideal Customer Profile

### Organizational Types
- `Role`, `Team`, `TeamMember`, `Goal`, `KPI`, `OKR`, `KeyResult` - Plain records with an `id`
- `RoleType`, `TeamType`, `TaskType`, `GoalEntityType` - schema.org.ai entities with a `$id`
- `EmployeeType` - Person employed by an organization, with employment type and status
- `CustomerEntityType` - Customer with segment, tier and status

### Utility Types
- `AIFunctionType<TOutput, TInput, TConfig>` - Generic AI function
- `EventHandlerType<TOutput, TInput>` - Workflow event handlers
- `WorkflowContextType` - Workflow execution context
- `RelationshipOperatorType` - Database relationship operators
- `ParsedFieldType` - Schema field definitions
- `ListOptions`, `ListResult`, `PaginationInfo` - Pagination types

### Type Guards
- `isWorker`, `isAgent`, `isHuman`
- `isTool`, `isToolParameter`, `isToolExecutionResult`
- `isStartup`, `isICP`
- `isLeanCanvas`, `isStoryBrand`, `isFounder`
- `isRole`, `isTeam`, `isGoal`, `isKPI`, `isOKR`
- `isRoleType`, `isTeamType`, `isTaskType`, `isGoalType`, `isEmployeeType`, `isCustomerType`

### Zod Schemas
- `WorkerSchema`, `AgentSchema`, `HumanSchema`
- `RoleSchema`, `TeamSchema`, `TaskSchema`

### Factory Functions
- `createAgent(opts)` - Create an AI agent
- `createHuman(opts)` - Create a human worker
- `createRole(opts)`, `createTeam(opts)` - Create a role or a team
- `createRoleType`, `createTeamType`, `createTaskType`, `createGoalType`, `createEmployeeType`, `createCustomerType` - Create the schema.org.ai entity

### Goal Helpers
- `calculateGoalProgress(goal)`, `rollupGoalProgress(parent, children)` - Progress from 0 to 100
- `getGoalsByOwner`, `getGoalsByStatus`, `getGoalsAtRisk` - Filter goals

### Progress Helpers
- `calculateProgress({ current, target })` - Progress from 0 to 1
- `calculateProgressPercent({ current, target })` - Progress from 0 to 100
- `isOnTrack({ current, target }, threshold?)` - Whether progress reaches the threshold, 0.8 by default
- `calculateGap({ current, target })` - `target - current`

## Usage

```typescript
import type {
  Thing,
  AgentType,
  HumanType,
  WorkflowContextType,
} from '@org.ai/types'

import { isAgent, createAgent } from '@org.ai/types'
```

## Type Reference

| Type | Purpose |
|------|---------|
| `AIFunctionType<TOutput, TInput, TConfig>` | Generic AI function with output-first parameter order |
| `EventHandlerType<TOutput, TInput>` | Workflow event handlers with typed context |
| `WorkflowContextType` | The `$` workflow proxy with `send`, `try`, `do`, `on`, `every` |
| `RelationshipOperatorType` | Database relationship operators (`->`, `~>`, `<-`, `<~`) |
| `ParsedFieldType` | Schema field definitions with relationship metadata |

## Why Output-First Generics?

Just like `Promise<T>` puts the important part first, `AIFunctionType<TOutput>` leads with what matters most:

```typescript
// Natural reading order: "an AI function that returns a Summary"
type Summarizer = AIFunctionType<Summary>

// vs the awkward alternative
type Summarizer = AIFunctionType<Document, Summary>  // Wait, which is which?
```

## License

MIT
