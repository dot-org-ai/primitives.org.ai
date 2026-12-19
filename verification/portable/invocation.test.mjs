// Offline spike. Point PRIMITIVES at a clean primitives.org.ai df81af80 checkout.
// TSX_DISABLE_CACHE=1 node --import "$PRIMITIVES/node_modules/tsx/dist/loader.mjs" --test invocation.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const root = process.env.PRIMITIVES
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
assert.equal(git('diff', 'df81af801f333f9ef8b329f1585bbe223afb3389', '--name-only', '--', 'packages/ai-database/src', 'packages/digital-specs/src/verify.mjs'), '')
const { MemoryProvider } = await import(join(root, 'packages/ai-database/src/memory-provider.ts'))
const { EntityAlreadyExistsError } = await import(join(root, 'packages/ai-database/src/errors.ts'))
const { verify } = await import(join(root, 'packages/digital-specs/src/verify.mjs'))

// Fixture labels stand in for full artifact pins. Grants and lookups are simulated.
const r4 = {
  scope: 'North', key: 'R4', verb: 'review@1', subject: 'agent',
  object: 'O7', input: 'note@1', day: '2028-01-17',
}
const type = 'Invocation'
function fixture() {
  const db = new MemoryProvider({ useAiFunctions: false })
  let next = 7
  let collisions = 0
  const rows = () => db.list(type)

  // This wrapper is the proposal under test. The real provider checks ID uniqueness.
  async function admit(request, { current = 'follow-up@1', lookup = 'complete', grant = true } = {}) {
    if (!grant) return { status: 'denied' }
    if (lookup !== 'complete') return { status: 'held' }
    const { scope, key, program, ...binding } = request
    const id = Buffer.from(JSON.stringify([scope, key])).toString('hex')
    const inputs = JSON.stringify(binding, Object.keys(binding).sort())
    let row = await db.get(type, id)
    if (!row) {
      try {
        row = await db.create(type, id, {
          scope, key, inputs, program: program ?? current, action: 'A' + next++,
        })
        return { status: 'created', action: row.action, program: row.program }
      } catch (error) {
        if (!(error instanceof EntityAlreadyExistsError)) throw error
        collisions++
        row = await db.get(type, id)
        if (!row) return { status: 'held' }
      }
    }
    if (row.inputs !== inputs || (program !== undefined && row.program !== program))
      return { status: 'conflict' }
    return { status: 'found', action: row.action, program: row.program }
  }
  return { admit, rows, collisions: () => collisions }
}

test('concurrent R4 deliveries race on one scoped binding', async () => {
  const { admit, rows, collisions } = fixture()
  const results = await Promise.all([admit(r4), admit(r4), admit(r4)])
  assert.deepEqual(results.map(r => r.status).sort(), ['created', 'found', 'found'])
  assert.ok(results.every(r => r.action === 'A7'))
  assert.equal(collisions(), 2)
  assert.equal((await rows()).length, 1)
})

test('lost reply and changed default preserve A7 and the original Program', async () => {
  const { admit } = fixture()
  await admit(r4)
  assert.deepEqual(await admit(r4, { current: 'follow-up@2' }), {
    status: 'found', action: 'A7', program: 'follow-up@1',
  })
})

test('changed request or explicitly changed pin cannot replace R4', async () => {
  const { admit, rows } = fixture()
  await admit(r4)
  for (const changed of [{ input: 'note@2' }, { program: 'follow-up@2' }, { subject: 'other' }]) {
    assert.deepEqual(await admit({ ...r4, ...changed }), { status: 'conflict' })
  }
  assert.equal((await rows()).length, 1)
  assert.equal((await admit(r4)).action, 'A7')
})

test('deliberate R5 and another scope’s R4 are distinct from North R4', async () => {
  const { admit, rows } = fixture()
  for (const request of [r4, { ...r4, key: 'R5' }, { ...r4, scope: 'South' }])
    assert.equal((await admit(request)).status, 'created')
  assert.equal(new Set((await rows()).map(r => r.action)).size, 3)
})

test('indeterminate lookup or denial makes no binding and discloses no Action', async () => {
  const { admit, rows } = fixture()
  for (const lookup of ['timeout', 'ambiguous', 'partial'])
    assert.deepEqual(await admit(r4, { lookup }), { status: 'held' })
  assert.equal((await rows()).length, 0)
  await admit(r4)
  assert.deepEqual(await admit(r4, { grant: false }), { status: 'denied' })
  assert.deepEqual(await admit(r4, { lookup: 'timeout' }), { status: 'held' })
  assert.equal((await rows()).length, 1)
})

test('compare the recorded binding, a substitution and missing evidence without dispatch', async () => {
  const { admit, rows } = fixture()
  const claims = [{ id: 'North/R4', expected: ['A7', 'follow-up@1'] }]
  await admit(r4)
  const [record] = await rows()
  const check = observations => verify({ claims, observations })
  const read = [record.action, record.program]
  const replay = check([{ id: 'North/R4', actual: read }])
  assert.equal(replay.status, 'pass')
  assert.equal(replay.attested, false)
  assert.equal(check([{ id: 'North/R4', actual: ['A7', 'follow-up@2'] }]).status, 'fail')
  assert.equal(check([]).status, 'inconclusive')
})
