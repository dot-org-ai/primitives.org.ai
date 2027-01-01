// Who updates reads UPGRADING.md, not each changelog. So each breaking change of the next release
// has a line there: marked **Next**, under or with the name of its package, and with something to
// search for that the changeset names too. A common name such as `create` also matches another row,
// so this finds a forgotten row only sometimes. After a release there are no changesets, and this
// passes.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

/** The names in the code of a text, such as `create` and `limit` for `` `create({ limit })` `` */
const names = (text) =>
  new Set(
    [...text.matchAll(/`([^`]+)`/g)].flatMap(([, code]) => code.match(/[\w$][\w$.-]{2,}/g) ?? [])
  )

/** The lines of the guide about the next release, each with its heading */
function nextLines(guide) {
  let heading = ''
  return guide.split('\n').flatMap((line) => {
    if (line.startsWith('#')) heading = line
    return line.includes('**Next') ? [`${heading} ${line}`] : []
  })
}

/** Whether a line of the guide is about a changeset */
function isAnnounced(changeset, lines) {
  const [, head, text] = changeset.split(/^---$/m)
  const packages = [...head.matchAll(/['"](.+?)['"]:/g)].map(([, name]) => name)
  const known = names(text)
  for (const name of packages) known.delete(name)
  return lines.some(
    (line) =>
      packages.some((name) => new RegExp(`(^|[\\s\`])${name}([\\s\`:]|$)`).test(line)) &&
      [...names(line)].some((name) => known.has(name))
  )
}

test('UPGRADING.md has a line for each breaking change of the next release', () => {
  const lines = nextLines(read('UPGRADING.md'))
  const missing = readdirSync(new URL('.changeset/', root)).filter((file) => {
    if (!file.endsWith('.md') || file === 'README.md') return false
    const changeset = read(`.changeset/${file}`)
    return /\bbreaking\b/i.test(changeset) && !isAnnounced(changeset, lines)
  })
  assert.deepEqual(missing, [], 'add a row with **Next:** to the section of the package')
})

test('a line counts only for its own package and with a name from the changeset', () => {
  const changeset = "---\n'ai-props': minor\n---\n\n**Breaking:** `render({ a: 1 })` throws.\n"
  const guide = (heading, row) => nextLines(`### ${heading}\n\n${row}\n`)
  assert.ok(
    isAnnounced(changeset, guide('ai-workflows and ai-props', '| `render(` | **Next:** … |'))
  )
  assert.ok(!isAnnounced(changeset, guide('ai-props', '| `render(` | It throws. |')))
  assert.ok(!isAnnounced(changeset, guide('ai-props', '| `parse(` | **Next:** It throws. |')))
  assert.ok(!isAnnounced(changeset, guide('ai-functions', '| `render(` | **Next:** … |')))
})
