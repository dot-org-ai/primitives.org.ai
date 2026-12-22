/** Calls TaskService through a service binding, so every call crosses real Workers RPC. */
import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import type { TaskService, TaskServiceCore } from '../src/worker.js'

// SELF is a service binding to this package's Worker. RPC makes every method async.
const binding = SELF as unknown as Pick<TaskService, 'open'>

describe('TaskService over a service binding', () => {
  it('open() returns the service', async () => {
    const service = (await binding.open()) as TaskServiceCore
    const task = await service.create({ name: 'Bound', description: 'Test' })
    expect(await service.getStatus(task.id)).toMatchObject({ id: task.id })
  })

  it('accepts calls on open() before it resolves', async () => {
    expect(await binding.open().getStatus('missing')).toBeNull()
  })
})
