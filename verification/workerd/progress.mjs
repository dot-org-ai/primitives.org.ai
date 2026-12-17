// One committed position with acknowledgements arriving independently.
// A source audit proves delivery. Publication can precede both.
import {
  transitions,
  prepareProperties,
  proposeFeature,
} from '../../packages/digital-specs/src/finite.mjs'

const empty = { committed: 0, delivered: 0, audited: 0, published: 0, pending: 0, fenced: false }
const events = ['save', 'delivered', 'audit', 'publish', 'ack', 'fence']
function step(state, event) {
  if (state.fenced) return { state, allowed: event === 'fence' }
  if (event === 'fence') {
    const allowed = !state.pending
    return { state: allowed ? { fenced: true, committed: state.committed } : state, allowed }
  }
  const committed = event === 'save' ? 1 : state.committed
  const audited = ['audit', 'ack'].includes(event) ? committed : state.audited
  const delivered = event === 'delivered' || audited ? committed : state.delivered
  const published = ['publish', 'ack'].includes(event) ? committed : state.published
  const pending = committed && !(audited && published) ? 1 : 0
  return {
    state: { committed, delivered, audited, published, pending, fenced: false },
    allowed: true,
  }
}

export function ownerProperties(observe) {
  const edges = transitions({
    initial: empty,
    events,
    next: (s, e) => step(s, e).state,
  })
  return prepareProperties([
    {
      name: 'digital-objects',
      contracts: [
        {
          id: 'owner-progress',
          given:
            'every reachable state of an owner with one retriable write and independent acknowledgements',
          when: 'the owner receives a write, delivery, audit, publication, combined acknowledgement or fence',
          then: 'only both proofs release the write, fencing requires no pending work and retirement is permanent',
          domains: { edge: edges },
          model: ({ edge }) => ({ before: edge.state, ...step(edge.state, edge.event) }),
          observe: ({ edge }) => observe([...edge.trace, edge.event]),
        },
      ],
    },
  ])
}

if (process.argv.includes('--propose'))
  process.stdout.write(
    proposeFeature(
      await ownerProperties(() => {
        throw Error('model only')
      })
    )
  )
