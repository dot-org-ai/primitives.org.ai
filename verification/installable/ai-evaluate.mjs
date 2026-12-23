// Runs one script in the local sandbox, with the Miniflare that a fresh install gets
import assert from 'node:assert/strict'
import { dispose, evaluate } from 'ai-evaluate/node'

const result = await evaluate({ script: 'return 1 + 1', fetch: null })
assert.ok(result.success, result.error)
assert.equal(result.value, 2)
const offline = await evaluate({ script: "await fetch('http://127.0.0.1:9')", fetch: null })
assert.match(String(offline.error), /not permitted to access the internet/)
await dispose()
