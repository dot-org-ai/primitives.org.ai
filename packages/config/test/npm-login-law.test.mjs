// After the sign-in in the browser, npm's approval page sometimes fails to load, and `npm login` waits
// on. The publish script then opens that page once. npm and the browser are stand-ins here.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { expectScript } from '../../../scripts/npm-in-expect.ts'

const skip =
  spawnSync('expect', ['-c', 'exit 0']).status !== 0 && '`expect` is not installed on this machine'
const id = '3f2a-Bc9'
const first = `https://www.npmjs.com/login?next=/login/cli/${id}`
const direct = `https://www.npmjs.com/login/cli/${id}`

/** Runs npm in `expect`. It prints `address`, waits for Enter, and is done after `seconds`. */
function npm(t, { address = first, seconds, command = 'login', code = 0 }) {
  const folder = mkdtempSync(join(tmpdir(), 'npm-login-law-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const log = join(folder, 'opened')
  const program = (name, text) =>
    writeFileSync(join(folder, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 })
  program(
    'npm',
    `printf 'Login at:\\n%s\\n' '${address}'
printf 'Press ENTER to open in the browser...'
read -r enter
sleep ${seconds}
echo done
exit ${code}`
  )
  for (const name of ['open', 'xdg-open']) {
    program(name, `echo "$@" >> '${log}'`)
  }
  const { status, stdout, stderr } = spawnSync('expect', ['-c', expectScript([command], 1)], {
    encoding: 'utf8',
    env: { ...process.env, PATH: folder + delimiter + process.env.PATH },
    timeout: 30_000,
  })
  const opened = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
  return { status, output: stdout + stderr, opened }
}

test('a login that is done early opens no second page', { skip }, (t) => {
  const { status, output, opened } = npm(t, { seconds: 0 })
  assert.equal(status, 0, output)
  assert.match(output, /done/)
  assert.deepEqual(opened, [])
  assert.doesNotMatch(output, /not done yet/)
})

test('a login that is stuck opens the approval page once, and says so', { skip }, (t) => {
  const { status, output, opened } = npm(t, { seconds: 4 })
  assert.equal(status, 0, output)
  assert.match(output, /done/)
  assert.deepEqual(opened, [direct])
  const lines = output.split('\n').filter((line) => line.includes(direct))
  assert.equal(lines.length, 1)
  assert.match(lines[0], /^The login is not done yet, so the script opened .* Approve the login/)
})

test('the exit code of npm stays after the approval page was opened', { skip }, (t) => {
  assert.equal(npm(t, { seconds: 3, code: 7 }).status, 7)
})

test('the script opens nothing for another address', { skip }, async (t) => {
  for (const address of [
    `https://www.npmjs.com.example/login?next=/login/cli/${id}`,
    `https://example.com/?u=${first}`,
    `http://www.npmjs.com/login?next=/login/cli/${id}`,
    `https://www.npmjs.com/login?next=/login/cli/${id}/../x`,
    `https://www.npmjs.com/login?next=/login/cli/${id};ls`,
    `https://www.npmjs.com/login?next=/login/cli/[exit]`,
    `https://www.npmjs.com/login?next=https://example.com/${id}`,
    `https://www.npmjs.com/login?next=/login/cli/`,
  ]) {
    await t.test(address, (t) => {
      const { status, output, opened } = npm(t, { address, seconds: 2 })
      assert.equal(status, 0, output)
      assert.deepEqual(opened, [])
      assert.doesNotMatch(output, /not done yet/)
    })
  }
})

test('only a login opens the approval page', { skip }, (t) => {
  assert.deepEqual(npm(t, { seconds: 2, command: 'publish' }).opened, [])
})
