#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { scoped, verify } from '../src/verify.mjs'

// Reads data only. Never import code or resolve a path from a report.
try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      profile: { type: 'string' },
      subject: { type: 'string' },
      json: { type: 'boolean' },
      'stale-control': { type: 'boolean' },
    },
  })
  const [file] = positionals
  if (positionals.length !== 1 || values.profile === '' || values.subject === '') {
    throw Error(
      'Usage: digital-specs-replay <file.json> [--profile file.feature [--subject subject.json]] [--stale-control] [--json]'
    )
  }
  if (values.subject && !values.profile) throw Error('--subject requires --profile')
  const data = JSON.parse(readFileSync(file, 'utf8'))
  const bundle = data.replay ?? data
  const evidence = values['stale-control'] ? bundle.staleControl : bundle
  if (!values.subject && (scoped(bundle) || (evidence !== bundle && scoped(evidence))))
    throw Error('Scoped replay requires --profile and --subject')
  let result
  if (values.subject) {
    const { replaySubject } = await import('../src/subject.mjs')
    result = replaySubject(
      readFileSync(values.profile, 'utf8'),
      JSON.parse(readFileSync(values.subject, 'utf8')),
      evidence
    )
  } else if (values.profile) {
    const { replayFeature } = await import('../src/finite.mjs')
    result = replayFeature(readFileSync(values.profile, 'utf8'), evidence, values.profile)
  } else {
    result = verify(evidence)
  }
  if (values.json) {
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
