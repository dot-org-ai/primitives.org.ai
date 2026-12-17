import { existsSync, readFileSync, readdirSync } from 'node:fs'
import {
  checkFeature,
  prepareProperties,
  proposeFeature,
} from '../packages/digital-specs/src/finite.mjs'

const flags = process.argv.slice(2)
if (flags.length > 1 || flags.some((x) => !['--json', '--propose'].includes(x)))
  throw Error('Usage: pnpm verify:primitives [--json | --propose]')

const root = new URL('../packages/', import.meta.url)
const packages = []
const names = new Set()
for (const dir of readdirSync(root).sort()) {
  const manifest = new URL(dir + '/package.json', root)
  if (!existsSync(manifest)) continue
  const { name } = JSON.parse(readFileSync(manifest, 'utf8'))
  if (!name || names.has(name)) throw Error('Missing or duplicate package name in ' + dir)
  names.add(name)
  const module = new URL('./spec.mjs', manifest)
  if (!existsSync(module)) throw Error('Missing packages/' + dir + '/spec.mjs')
  packages.push({ name, contracts: (await import(module.href)).default })
}
const properties = await prepareProperties(packages)
if (flags.includes('--propose')) {
  process.stdout.write(proposeFeature(properties))
} else {
  const profile =
    process.env.DIGITAL_SPECS_PROFILE ?? new URL('./primitives.feature', import.meta.url)
  const source = readFileSync(profile, 'utf8')
  const report = await checkFeature(source, properties)
  for (const example of report.counterexamples) console.error(JSON.stringify(example))
  if (flags.includes('--json')) {
    console.log(JSON.stringify(report))
  } else {
    for (const c of report.coverage) console.log(c.status, c.id, c.assignments)
    console.log(
      report.status,
      packages.length,
      'packages,',
      properties.size,
      'properties,',
      report.replay.claims.length,
      'assignments (finite, unsigned)'
    )
  }
  process.exitCode = { pass: 0, fail: 1, inconclusive: 2 }[report.status]
}
