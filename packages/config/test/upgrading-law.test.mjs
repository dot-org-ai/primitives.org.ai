// Who updates reads UPGRADING.md, not each changelog. So each breaking change has a line there, under
// or with the name of its package, and with something to search for that the changeset names too. A
// common name such as `create` also matches another row, so this finds a forgotten row only sometimes.
//
// The line of a changeset has the mark **Next**. `changeset version` moves the changesets to the
// changelogs. Then the mark becomes the version, such as **2.7.0**, and this reads the newest section
// of each changelog instead.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { getPackageDirs, isPublishable, readPackageJson } from '../../../scripts/packages.ts'

const root = new URL('../../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

/** The names in the code of a text, such as `create` and `limit` for `` `create({ limit })` `` */
const names = (text) =>
  new Set(
    [...text.matchAll(/`([^`]+)`/g)].flatMap(([, code]) => code.match(/[\w$][\w$.-]{2,}/g) ?? [])
  )

const next = /\*\*Next/
const released = /\*\*\d+\.\d+\.\d+/

/** The lines of the guide with a mark, each with its heading */
function markedLines(guide, mark) {
  let heading = ''
  return guide.split('\n').flatMap((line) => {
    if (line.startsWith('#')) heading = line
    return mark.test(line) ? [`${heading} ${line}`] : []
  })
}

/** The packages and the text of a changeset */
function parseChangeset(changeset) {
  const [, head, text] = changeset.split(/^---$/m)
  return { packages: [...head.matchAll(/['"](.+?)['"]:/g)].map(([, name]) => name), text }
}

/** The texts of the entries in the section of a version */
function entriesOf(changelog, version) {
  const section = changelog.split(/^## /m).find((part) => part.split('\n')[0].trim() === version)
  return (section ?? '').split(/^- (?:[0-9a-f]{7,}: )?/m).slice(1)
}

const isBreaking = (text) => /\bbreaking\b/i.test(text)

/** Whether a line of the guide is about a change */
function isAnnounced({ packages, text }, lines) {
  const known = names(text)
  for (const name of packages) known.delete(name)
  return lines.some(
    (line) =>
      packages.some((name) => new RegExp(`(^|[\\s\`])${name}([\\s\`:]|$)`).test(line)) &&
      [...names(line)].some((name) => known.has(name))
  )
}

test('UPGRADING.md has a line for each breaking change of the next release', () => {
  const lines = markedLines(read('UPGRADING.md'), next)
  const missing = readdirSync(new URL('.changeset/', root)).filter((file) => {
    if (!file.endsWith('.md') || file === 'README.md') return false
    const change = parseChangeset(read(`.changeset/${file}`))
    return isBreaking(change.text) && !isAnnounced(change, lines)
  })
  assert.deepEqual(missing, [], 'add a row with **Next:** to the section of the package')
})

test('UPGRADING.md has a line for each breaking change of the newest versions', () => {
  // A change of several packages is in the changelog of each, and needs one line
  const changes = new Map()
  for (const dir of getPackageDirs()) {
    const manifest = readPackageJson(dir)
    const file = `${dir}/CHANGELOG.md`
    if (!isPublishable(manifest) || !existsSync(file)) continue
    for (const text of entriesOf(readFileSync(file, 'utf8'), manifest.version)) {
      const key = text.trim()
      if (!isBreaking(key)) continue
      changes.set(key, [...(changes.get(key) ?? []), manifest.name])
    }
  }
  const lines = markedLines(read('UPGRADING.md'), released)
  const missing = [...changes]
    .filter(([text, packages]) => !isAnnounced({ packages, text }, lines))
    .map(([text, packages]) => `${packages.join(', ')}: ${text.slice(0, 120)}`)
  assert.deepEqual(missing, [], 'replace **Next** by the version, or add a row with the version')
})

test('the entries of a changelog are those of one version', () => {
  const changelog =
    '# a\n\n## 1.1.0\n\n### Minor Changes\n\n- 1234567: One\n\n  - more\n- Two\n\n## 1.0.0\n\n- Old\n'
  assert.deepEqual(
    entriesOf(changelog, '1.1.0').map((text) => text.trim()),
    ['One\n\n  - more', 'Two']
  )
  assert.deepEqual(entriesOf(changelog, '2.0.0'), [])
})

test('a line counts only for its own package and with a name from the change', () => {
  const change = parseChangeset(
    "---\n'ai-props': minor\n---\n\n**Breaking:** `render({ a: 1 })` throws.\n"
  )
  const guide = (heading, row, mark = next) => markedLines(`### ${heading}\n\n${row}\n`, mark)
  assert.ok(isAnnounced(change, guide('ai-workflows and ai-props', '| `render(` | **Next:** … |')))
  assert.ok(isAnnounced(change, guide('ai-props', '| `render(` | **2.7.0:** … |', released)))
  assert.ok(!isAnnounced(change, guide('ai-props', '| `render(` | **Next:** … |', released)))
  assert.ok(!isAnnounced(change, guide('ai-props', '| `render(` | It throws. |')))
  assert.ok(!isAnnounced(change, guide('ai-props', '| `parse(` | **Next:** It throws. |')))
  assert.ok(!isAnnounced(change, guide('ai-functions', '| `render(` | **Next:** … |')))
})
