#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { checkChange, digest, parseDefinition } from '../dist/definition.js'

const usage = 'Usage: check-startup FILE [--previous FILE]'

/** Reads one file, prints its problems, and returns the definition if there are none. */
function read(file) {
  const { definition, problems } = parseDefinition(readFileSync(file, 'utf8'))
  print(problems, file)
  return definition
}

function print(problems, file) {
  for (const { code, path, message } of problems) {
    console.error(`${file}: ${path ? path + ': ' : ''}${message} (${code})`)
  }
}

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { previous: { type: 'string' } },
  })
  const [file] = positionals
  if (positionals.length !== 1 || values.previous === '') throw Error(usage)

  const definition = read(file)
  const previous = values.previous === undefined ? undefined : read(values.previous)
  const problems = definition && previous ? checkChange(previous, definition) : []
  print(problems, file)
  if (definition) console.log(await digest(definition))
  const valid = definition && (previous || values.previous === undefined) && !problems.length
  process.exitCode = valid ? 0 : 1
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
