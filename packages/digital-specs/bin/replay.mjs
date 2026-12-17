#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { verify } from '../src/verify.mjs'

// Reads data only. Never import code or resolve a path from a report.
try {
  const [file, ...flags] = process.argv.slice(2)
  if (
    !file ||
    file.startsWith('--') ||
    flags.some((f) => !['--stale-control', '--json'].includes(f))
  ) {
    throw Error('Usage: digital-specs-replay <file.json> [--stale-control] [--json]')
  }
  const data = JSON.parse(readFileSync(file, 'utf8'))
  const bundle = data.replay ?? data
  const result = verify(flags.includes('--stale-control') ? bundle.staleControl : bundle)
  if (flags.includes('--json')) {
    console.log(JSON.stringify(result))
  } else {
    const passing = result.checks.filter((c) => c.status === 'pass').length
    console.log(
      result.status.toUpperCase(),
      passing + '/' + result.checks.length,
      'checks  |  unsigned replay'
    )
    for (const check of result.checks) {
      if (check.status === 'pass') continue
      console.log(check.status.padEnd(13), JSON.stringify(check.id))
      if (check.status === 'fail') {
        console.log('  expected   ', JSON.stringify(check.expected))
        console.log('  observed   ', JSON.stringify(check.actual))
      }
    }
  }
  process.exitCode = { pass: 0, fail: 1, inconclusive: 2 }[result.status]
} catch (error) {
  console.error('Cannot replay', JSON.stringify(error.message))
  process.exitCode = 2
}
