# digital-tasks

![Stability: Experimental](https://img.shields.io/badge/stability-experimental-red)

Task management primitives for digital workers (agents and humans).

## Overview

`digital-tasks` provides a comprehensive framework for managing tasks that can be executed by AI agents, humans, or hybrid teams. Every task wraps a function (code, generative, agentic, or human) with lifecycle management, worker assignment, and dependency tracking.

**Key concept:** Task = Function + metadata (status, progress, assignment, dependencies)

## Installation

```bash
npm install digital-tasks
```

```bash
pnpm add digital-tasks
```

```bash
yarn add digital-tasks
```

## Quick Start

### Creating and Managing Tasks

```typescript
import {
  createTask,
  startTask,
  updateProgress,
  completeTask,
  taskQueue
} from 'digital-tasks'

// Create a task from a function definition
const task = await createTask({
  function: {
    type: 'generative',
    name: 'summarize',
    description: 'Summarize text content',
    args: { text: 'The text to summarize' },
    output: 'string',
  },
  input: { text: 'Long article content...' },
  priority: 'high',
})

// Start working on the task
await startTask(task.id, { type: 'agent', id: 'agent_1', name: 'Summarizer' })

// Update progress
await updateProgress(task.id, 50, 'Processing content')

// Complete the task
await completeTask(task.id, 'Summary of the article...')
```

### Projects with Parallel/Sequential Tasks

```typescript
import {
  createProject,
  task,
  parallel,
  sequential,
  toMarkdown
} from 'digital-tasks'

const project = createProject({
  name: 'Launch Feature',
  tasks: [
    parallel(
      task('Design mockups'),
      task('Write tech spec'),
    ),
    sequential(
      task('Implement backend'),
      task('Implement frontend'),
      task('Write tests'),
    ),
  ],
})

// Convert to markdown for display
const markdown = toMarkdown(project)
// Output:
// # Launch Feature
//
// - [ ] Design mockups
// - [ ] Write tech spec
//
// 1. [ ] Implement backend
// 2. [ ] Implement frontend
// 3. [ ] Write tests
```

## API Reference

### Task Management

#### `createTask(options)`

Creates a new task from a function definition.

```typescript
const task = await createTask({
  function: FunctionDefinition,  // The function to execute
  input?: unknown,               // Input data for the function
  priority?: TaskPriority,       // 'low' | 'normal' | 'high' | 'urgent' | 'critical'
  allowedWorkers?: WorkerType[], // 'code' | 'generative' | 'agent' | 'human' | 'team' | 'any'
  assignTo?: WorkerRef,          // Assign to a specific worker
  dependencies?: string[],       // Task IDs this task depends on
  scheduledFor?: Date,           // Schedule for later execution
  deadline?: Date,               // Task deadline
  timeout?: number,              // Timeout in milliseconds
  tags?: string[],               // Tags for organization
  parentId?: string,             // Parent task ID (for subtasks)
  projectId?: string,            // Project this task belongs to
  metadata?: Record<string, unknown>
})
```

#### `startTask(taskId, worker)`

Starts work in the default in-memory queue. An unassigned task must be
eligible for a claim. For an assigned task the worker ID and type must match
the assignment. Worker restrictions, schedule and prerequisites still apply.
The call returns `undefined` on refusal. An active owner's retry returns the
current task without recording another start. Check the result before running
any work.

```typescript
const worker: WorkerRef = { type: 'agent', id: 'agent_1', name: 'Worker' }
const task = await startTask(taskId, worker)
```

#### `updateProgress(taskId, percent, step?)`

Updates the progress of a task.

```typescript
await updateProgress(taskId, 75, 'Finalizing output')
```

#### `completeTask(taskId, output)`

Marks a task as completed with the given output.

```typescript
const result = await completeTask(taskId, { summary: 'Task result' })
// result.success === true
// result.output contains the output
```

#### `failTask(taskId, error)`

Marks a task as failed with an error.

```typescript
const result = await failTask(taskId, 'Something went wrong')
// or
const result = await failTask(taskId, new Error('Something went wrong'))
```

#### `cancelTask(taskId, reason?)`

Cancels a task.

```typescript
const cancelled = await cancelTask(taskId, 'No longer needed')
```

#### `waitForTask(taskId, options?)`

Waits for a task to complete, fail, or be cancelled.

```typescript
const result = await waitForTask(taskId, {
  timeout: 60000,      // 60 seconds (default: 5 minutes)
  pollInterval: 1000   // Check every second (default: 1 second)
})
```

#### `addComment(taskId, comment, author?)`

Adds a comment to a task's event history.

```typescript
await addComment(taskId, 'This is looking good', { type: 'human', id: 'user_1' })
```

#### `createSubtask(parentTaskId, options)`

Creates a subtask of an existing task.

```typescript
const subtask = await createSubtask(parentTaskId, {
  function: { type: 'generative', name: 'subtask', args: {}, output: 'string' }
})
```

#### `getSubtasks(parentTaskId)`

Gets all subtasks of a parent task.

```typescript
const subtasks = await getSubtasks(parentTaskId)
```

### Task Queue

#### `taskQueue`

Global task queue instance.

```typescript
import { taskQueue } from 'digital-tasks'

// Query tasks
const tasks = await taskQueue.query({
  status: 'queued',
  priority: ['high', 'urgent'],
  tags: ['frontend'],
  sortBy: 'priority',
  sortOrder: 'desc'
})

// Get queue statistics
const stats = await taskQueue.stats()
// { total, byStatus, byPriority, avgWaitTime, avgCompletionTime }
```

#### `createTaskQueue(options?)`

Creates an independent in-memory queue. The optional settings remain for
compatibility. The caller controls concurrency and timeouts, and the queue
lives only in the current process. Within this instance, discovery and direct
`queue.claim(id, worker)` use the same eligibility rules. Concurrent claims
have at most one winner. A claim returning `false` leaves the task unchanged.

IDs and dependencies are local to a queue. A project filter only narrows
queries. Hosts serving multiple businesses must choose a separate queue per
trusted scope and authenticate workers before accepting their references.
Independent processes require coordination through shared durable storage.

For the separate Worker service, `TaskServiceCore.retry(id)` checks the
current failure inside the task Durable Object. At most one request can
consume that failure. Set `metadata.maxRetries` to zero to disable retries.
An accepted retry increments `metadata.retryCount`, keeps the input and
clears the previous attempt's assignment, progress, output, error and timestamps.

`TaskServiceCore.executeWithAI(id)` reserves one execution attempt before
calling the provider. A missing binding, provider error or empty text result
leaves the task failed. Successful text output completes the task and
satisfies its dependants. Use `retry(id)` to reopen a failed attempt.
Late AI replies cannot finish a cancelled task or a newer attempt.
The same applies to a worker that calls `complete`, `fail` or `updateProgress`.
The connection that started a task can only update that attempt. After a retry,
any other connection must pass the attempt it holds, which is the started task's
`metadata.retryCount`, as in `complete(id, output, { attempt: 1 })`.

The Worker service checks the same schedule and dependencies when listing
ready tasks, starting a task directly or dequeuing it. A delay passed to
`enqueue` can postpone a scheduled start. It cannot bring that start forward.
Scheduling and enqueueing are limited to waiting tasks. The Durable Object
persists the outcome, dependent tasks and queue membership together.
Deploy the service and its Durable Object together so both use the same RPCs.

##### Scopes

Each tenant, environment, namespace, branch and variant has its own Durable
Object, so identical task IDs, dependencies and queues never meet. A task that
depends on an ID from another scope waits as if that ID did not exist.

`TaskService` serves one scope, read from the `TASK_SCOPE` variable. Without a
complete scope it refuses connections. Callers cannot choose a scope.

```jsonc
// wrangler.jsonc
"vars": {
  "TASK_SCOPE": { "tenant": "acme", "env": "live", "ns": "shop", "branch": "main", "variant": "control" }
}
```

The service asks `@cf/meta/llama-3.3-70b-instruct-fp8-fast` on Workers AI. Set the variable `WORKERS_AI_MODEL` for
another model, such as `@cf/meta/llama-4-scout-17b-16e-instruct` or the small and cheap
`@cf/ibm-granite/granite-4.0-h-micro`. It must give its answer in `response`. For a model that is not named here, also
set `WORKERS_AI_CONTEXT_WINDOW` to its context window in tokens. Without it the service assumes 24,000 for the length
of an answer, so a long prompt gets a short one. It also cannot notice an answer that was cut off because the window
was full, and takes it as complete.

A host with several tenants authenticates each caller and supplies a grant.
The scope is fixed for the connection. `authorize` runs before every operation,
so a connection held after access is revoked stops working.

```ts
import { TaskServiceCore } from 'digital-tasks/worker'

const session = await authenticate(request)
const tasks = new TaskServiceCore(env, {
  scope: session.scope, // from the verified session, never from request input
  authorize: () => sessions.isActive(session.id),
})
```

##### Upgrading a deployment that has tasks

Earlier versions kept every task in one object named `global`. Those tasks stay
where they are. If any exist, every operation fails until `TASK_GLOBAL_SCOPE`
names the scope that owns them.

**Stop the old version before the new one takes traffic.** An instance looks for
old tasks until it once finds none, and then not again. In a gradual deployment,
a task that the old version still stores in `global` can stay hidden after that
until the instance is replaced. Pause whatever creates tasks, deploy to 100% at
once, and resume when no old instance is left. If you cannot pause, deploy the
new version with `TASK_GLOBAL_SCOPE` set, so that those tasks have an owner.

- **One tenant.** Set `TASK_GLOBAL_SCOPE` to the same value as `TASK_SCOPE`.
  That scope keeps using the existing object. No data moves.
- **Several tenants sharing the object.** Stored tasks carry no tenant, so only
  you can divide them. Set `TASK_GLOBAL_SCOPE` to a scope that no tenant holds.
  Read the tasks through it, then create each one under its owner's scope.

Keep the variable set for as long as the old tasks exist. Its value grants
access to all of them, so never point it at another tenant.

### Project DSL

#### `task(title, options?)`

Creates a task definition for use in projects.

```typescript
const t = task('Implement feature', {
  description: 'Build the new dashboard widget',
  priority: 'high',
  functionType: 'agentic',  // 'code' | 'generative' | 'agentic' | 'human'
  assignTo: { type: 'agent', id: 'agent_1' },
  tags: ['feature', 'dashboard'],
  subtasks: [
    task('Write tests'),
    task('Update documentation')
  ]
})
```

#### `parallel(...tasks)`

Groups tasks that can run simultaneously.

```typescript
parallel(
  task('Design UI'),
  task('Write API specs'),
  task('Set up infrastructure'),
)
```

#### `sequential(...tasks)`

Groups tasks that must run in order.

```typescript
sequential(
  task('Implement backend'),
  task('Implement frontend'),
  task('Integration testing'),
)
```

#### `createProject(options)`

Creates a new project.

```typescript
const project = createProject({
  name: 'Feature Launch',
  description: 'Ship the new dashboard feature',
  tasks: [...],
  defaultMode: 'sequential',  // or 'parallel'
  owner: { type: 'human', id: 'user_1', name: 'John' },
  tags: ['q1', 'priority']
})
```

#### `workflow(name, description?)`

Fluent API for building projects.

```typescript
const project = workflow('Feature Launch')
  .parallel(
    task('Design'),
    task('Spec'),
  )
  .then(task('Implement'))
  .then(task('Test'))
  .parallel(
    task('Deploy staging'),
    task('Update docs'),
  )
  .then(task('Deploy production'))
  .build()
```

#### `materializeProject(project)`

Each project task enters the queue with its final ID. Reusing a project ID
and task index returns the existing task, including any saved outcome. Use a
new project ID to run a changed definition. A parallel group waits for all
incoming prerequisites and releases its successor after every branch finishes.

```typescript
const { project, tasks } = await materializeProject(project)
// tasks is an array of Task objects ready for execution
```

### Dependency Graph Utilities

#### `getDependants(taskId, allTasks)`

Gets all tasks that depend on the given task.

```typescript
const dependants = getDependants('task_1', allTasks)
```

#### `getDependencies(task, allTasks)`

Gets all tasks that the given task depends on.

```typescript
const dependencies = getDependencies(task, allTasks)
```

#### `getReadyTasks(allTasks)`

Gets tasks that are ready to execute (no unsatisfied dependencies).

```typescript
const ready = getReadyTasks(allTasks)
```

#### `hasCycles(allTasks)`

Checks if the task dependency graph contains cycles.

```typescript
if (hasCycles(allTasks)) {
  console.error('Circular dependency detected!')
}
```

#### `sortTasks(allTasks)`

Sorts tasks in topological order (dependencies first).

```typescript
const sorted = sortTasks(allTasks)
```

### Markdown Integration

#### `parseMarkdown(markdown)`

Parses a markdown task list into a Project.

```typescript
const markdown = `
# My Project

## Planning (parallel)
- [ ] Design mockups
- [ ] Write technical spec
- [x] Create project board

## Implementation (sequential)
1. [ ] Implement backend API
2. [-] Implement frontend UI
   - [ ] Create components
   - [ ] Add state management
3. [ ] Write tests
`

const project = parseMarkdown(markdown)
```

**Markdown Syntax:**
- `- [ ]` - Unordered/parallel tasks
- `1. [ ]` - Ordered/sequential tasks
- `- [x]` - Completed task
- `- [-]` - In progress task
- `- [~]` - Blocked task
- `- [!]` - Failed task
- `- [/]` - Cancelled task
- `- [?]` - In review task
- Indentation (2 spaces) - Subtasks
- `# Heading` - Project name
- `## Heading` - Task group/section
- `## Section (parallel)` or `## Section (sequential)` - Explicit execution mode

**Priority markers in task titles:**
- `!!` - Critical priority
- `!` - Urgent priority
- `^` - High priority
- `v` - Low priority. Write `v verify` or `vLow` to keep titles like `verify` unambiguous.

#### `toMarkdown(project, options?)`

Serializes a Project to markdown.

```typescript
const markdown = toMarkdown(project, {
  includeStatus: true,    // Include status markers (default: true)
  includePriority: false, // Include priority markers (default: false)
  indentSize: 2,          // Indent size in spaces (default: 2)
  includeSections: true   // Include section headings (default: true)
})
```

#### `syncStatusFromMarkdown(project, markdown)`

Updates task statuses in a project from edited markdown.

```typescript
const updatedProject = syncStatusFromMarkdown(project, editedMarkdown)
```

## Types

### Task

```typescript
interface Task<TInput = unknown, TOutput = unknown> {
  id: string
  function: FunctionDefinition<TInput, TOutput>
  status: TaskStatus
  priority: TaskPriority
  input?: TInput
  output?: TOutput
  error?: string
  allowedWorkers?: WorkerType[]
  assignment?: TaskAssignment
  dependencies?: TaskDependency[]
  progress?: TaskProgress
  createdAt: Date
  scheduledFor?: Date
  deadline?: Date
  startedAt?: Date
  completedAt?: Date
  timeout?: number
  parentId?: string
  projectId?: string
  tags?: string[]
  metadata?: Record<string, unknown>
  events?: TaskEvent[]
}
```

### TaskStatus

```typescript
type TaskStatus =
  | 'pending'      // Created but not started
  | 'queued'       // In queue waiting for worker
  | 'assigned'     // Assigned to a worker
  | 'in_progress'  // Being worked on
  | 'blocked'      // Waiting on dependency
  | 'review'       // Awaiting review
  | 'completed'    // Successfully finished
  | 'failed'       // Failed with error
  | 'cancelled'    // Cancelled
```

### TaskPriority

```typescript
type TaskPriority = 'low' | 'normal' | 'high' | 'urgent' | 'critical'
```

### WorkerRef

```typescript
interface WorkerRef {
  type: WorkerType  // 'code' | 'generative' | 'agent' | 'human' | 'team' | 'any'
  id: string
  name?: string
  role?: string
}
```

### FunctionDefinition

Tasks wrap function definitions from `ai-functions`:

```typescript
// Code function - generates/executes code
interface CodeFunctionDefinition {
  type: 'code'
  name: string
  args: Record<string, unknown>
  output: string
  code: string
  language: string
}

// Generative function - AI generates content (no tools)
interface GenerativeFunctionDefinition {
  type: 'generative'
  name: string
  description?: string
  args: Record<string, unknown>
  output: string
}

// Agentic function - AI with tools in a loop
interface AgenticFunctionDefinition {
  type: 'agentic'
  name: string
  args: Record<string, unknown>
  output: string
  tools: unknown[]
}

// Human function - requires human input
interface HumanFunctionDefinition {
  type: 'human'
  name: string
  description?: string
  args: Record<string, unknown>
  output: string
  instructions: string
}
```

## Dependencies

- `ai-functions` - Function definition types and utilities
- `digital-tools` - Tool definitions for agentic functions
- `digital-workers` - Worker primitives

## License

MIT
