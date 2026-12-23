import { describe, expect, it } from 'vitest'
import {
  InvocationHandleImpl,
  type InvocationEvent,
  type InvocationState,
} from '../../src/v3/index.js'

function deliveredHandle() {
  const handle = new InvocationHandleImpl<string>('inv_1')
  const reach = (state: InvocationState) =>
    handle.emit({ kind: 'state-changed', state, at: new Date() })
  reach('DELIVERED')
  handle.emit({ kind: 'delivered', payload: 'done' })
  return { handle, reach }
}

async function record(events: AsyncIterable<InvocationEvent<string>>): Promise<string[]> {
  const seen: string[] = []
  for await (const event of events) {
    seen.push(event.kind === 'state-changed' ? event.state : event.kind)
  }
  return seen
}

describe('the event stream of an accepted invocation', () => {
  it('ends when it starts after the acceptance', async () => {
    const { handle, reach } = deliveredHandle()
    reach('ACCEPTED')
    expect(await record(handle.events)).toEqual([])
  })

  it('ends with the acceptance when it started before', async () => {
    const { handle, reach } = deliveredHandle()
    const seen = record(handle.events)
    reach('ACCEPTED')
    expect(await seen).toEqual(['ACCEPTED'])
  })

  it('has the events of a later dispute when it starts after that', async () => {
    const { handle, reach } = deliveredHandle()
    reach('ACCEPTED')
    reach('DISPUTED')
    const seen = record(handle.events)
    reach('ESCALATED_TO_HUMAN_REVIEW')
    reach('CLOSED')
    expect(await seen).toEqual(['ESCALATED_TO_HUMAN_REVIEW', 'CLOSED'])
  })
})
