# worklists

Give a worker two ordered views of the work they can see. A single view can
span workflows, direct requests, physical work and digital work.

```ts
import { worklist } from 'worklists'

const worker = { type: 'human', id: 'inspector' } as const
const { mine, pool } = worklist(
  [
    {
      id: 'capture',
      title: 'Photograph the odometer',
      status: 'assigned',
      assignment: { worker },
      priority: 'high',
      createdAt: new Date(0),
    },
    {
      id: 'review',
      title: 'Review a vehicle history report',
      status: 'queued',
      allowedWorkers: ['human', 'agent'],
      priority: 'normal',
      createdAt: new Date(1),
    },
  ],
  { worker }
)

mine.map(task => task.title) // ['Photograph the odometer']
pool.map(task => task.title) // ['Review a vehicle history report']
```

## Reading a snapshot

Pass the current tasks from a source such as [digital-tasks](../digital-tasks).
Use one record per task ID within a tenant. Duplicate IDs in the selected scope
are rejected. The caller authenticates the worker, resolves roles and grants,
and supplies only records and fields the worker may see. For a robot, use the
identity of the agent operating it.

- `mine` follows the current primary assignment by worker type and ID.
  It includes blocked or scheduled assignments so the worker can see what
  remains outstanding. Completed, failed and cancelled tasks drop out.
- `pool` includes unassigned pending or queued work whose schedule has arrived,
  whose blocking dependencies are satisfied and whose worker policy permits
  this worker. An omitted policy or `['any']` permits any worker. An empty
  list permits none. An explicitly `scheduled` task stays out of the pool
  until its owner moves it to `pending` or `queued`.

Both lists sort by priority (critical first), oldest creation time, then
ascending ID. This gives stable ties even if the underlying queue uses
insertion order. The arrays reference the original records. Project a fresh
snapshot after a change. The package has no runtime dependencies or storage.

Pass `{ worker, tenant }` for tasks tagged with a tenant. Omitting `tenant`
selects only untagged records from a source already scoped by the caller.
The optional `now` Date evaluates schedules against the supplied snapshot.

## Claiming work

Multiple workers can see the same available task. The source still decides
who can claim it. For a tenant-scoped, authorized `digital-tasks` queue,
refresh after a lost race.

```ts
const [next] = worklist(await queue.query({}), { worker }).pool
if (next && (await queue.claim(next.id, worker))) {
  // The queue accepted this claim.
}
```

The host owns assignment changes, execution, evidence and completion.
