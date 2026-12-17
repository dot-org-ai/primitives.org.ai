import { ZERO, sealVersion, canonical } from './src/durable-contract.ts'
import { sendJournal, auditJournal, basinStream } from './src/durable-pipeline.ts'

const route = {
  tenant: 'one',
  ns: 'listings',
  env: 'test',
  branch: 'main',
  variant: 'control',
  owner: 'writer',
  obj: 'local',
  gen: 1,
  epoch: 1,
}
function version(seq, prev, changes = {}) {
  return sealVersion({
    ...route,
    seq,
    prev,
    actor: 'buyer',
    session: 'web',
    act: 'save-' + seq,
    step: 1,
    ts: 1,
    source: 'test',
    type: 'Bookmark',
    id: 'home',
    event: 'saved',
    deleted: 0,
    rels: [],
    data: '{"release":"R' + seq + '"}',
    content: '',
    ...changes,
  })
}
const one = version('1', ZERO)
const two = version('2', one.digest)
const rows = {
  one,
  two,
  fork: version('2', one.digest, { data: '{}' }),
  foreign: version('1', ZERO, { tenant: 'other' }),
}
const envelopes = {}
for (const [name, row] of Object.entries(rows))
  envelopes[name] = JSON.stringify({ payload: canonical(row) })
const choices = ['empty', 'one', 'two', 'fork', 'foreign']

export default [
  {
    id: 'journal-completeness',
    given:
      'a trusted two-write head and three deliveries that can repeat, fork, cross tenants or disappear',
    when: 'a reader checks the private R2 records in arrival order',
    then: 'only the exact two positions in either order with optional exact retries prove the head',
    domains: { first: choices, second: choices, third: choices },
    model(input) {
      const set = new Set(Object.values(input))
      return set.has('one') && set.has('two') && !set.has('fork') && !set.has('foreign')
    },
    observe({ first, second, third }) {
      const files = [first, second, third]
        .filter((key) => key !== 'empty')
        .map((key) => envelopes[key])
      try {
        return auditJournal(two, files).complete
      } catch (error) {
        if (!['outside_interval', 'pin_mismatch', 'conflicting_replay'].includes(error.message))
          throw error
        return false
      }
    },
  },
  {
    id: 'journal-handoff',
    given: 'a committed change, a matching or stale generation and a stream response',
    when: 'a self-hosted writer attempts delivery',
    then: 'only current rows reach the stream and only a successful response completes the handoff',
    domains: { gen: [1, 2], status: [200, 202, 400, 429, 503] },
    model: ({ gen, status }) => [gen === 1 ? 1 : 0, gen === 1 && status < 300],
    async observe({ gen, status }) {
      let calls = 0
      const stream = basinStream('test', 'synthetic', async (_url, init) => {
        if (init.body !== '[' + envelopes.one + ']') throw Error('unexpected payload')
        calls++
        return new Response(null, { status })
      })
      try {
        await sendJournal(stream, { ...route, gen }, [one])
        return [calls, true]
      } catch (error) {
        if (!['invalid_journal_batch', 'stream_rejected_' + status].includes(error.message))
          throw error
        return [calls, false]
      }
    },
  },
]
