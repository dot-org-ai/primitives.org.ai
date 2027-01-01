#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { checkChange, digest, parseDefinition } from '../dist/definition.js'

const usage = 'Usage: check-startup FILE [--previous FILE]'

/** Reads one file, prints its problems, and returns the definition if there are none. */
function read(file) {
  const { definition, problems } = parseDefinition(readFileSync(file, 'utf8'))
  print(problems, file)
  return definition
}

/** Compares the code of each source with its digest. The code is read, and never run. */
function checkCode({ product }, file) {
  const folder = realpathSync(dirname(file))
  return Object.entries(product.sources).flatMap(([type, { code, digest }]) => {
    if (code === undefined) return []
    const problem = (code, field, message) => [
      { code, path: `product.sources.${type}.${field}`, message },
    ]
    let path, bytes
    try {
      path = realpathSync(join(folder, code))
      if (!path.startsWith(folder.endsWith(sep) ? folder : folder + sep)) {
        return problem('code-outside', 'code', 'Keep the file in the folder of the definition.')
      }
      bytes = readFileSync(path)
    } catch {
      return problem('code-missing', 'code', `Add the file ${code}. It cannot be read.`)
    }
    const right = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
    return [
      ...(digest === right ? [] : problem('wrong-digest', 'digest', `Write ${right}.`)),
      ...(parses(bytes)
        ? []
        : problem('code-syntax', 'code', 'Write a JavaScript module. ' + syntax)),
      ...(OTHER_FILES.test(bytes.toString()) ? problem('code-imports', 'code', selfContained) : []),
    ]
  })
}

const syntax = 'This one does not parse, as `node --check` shows.'
const selfContained =
  'Put all code in this one file, so that the digest covers it. The word `import`, `require(` and ' +
  '`export ... from` are refused, also inside comments and texts.'

/**
 * Whatever can load another file: the word `import`, a call of `require`, or `from` before the name
 * of a file. Only blanks and comments can stand between those, so a comment counts as well.
 */
const OTHER_FILES = /\bimport\b|\brequire\s*(?:\(|\/[/*])|\bfrom\s*(?:['"]|\/[/*])/

/** Parses the code as a module, without running it. */
function parses(bytes) {
  const folder = mkdtempSync(join(tmpdir(), 'check-startup-'))
  try {
    const copy = join(folder, 'code.mjs')
    writeFileSync(copy, bytes)
    // Options from the environment could load and run other code
    const env = { ...process.env, NODE_OPTIONS: '' }
    return spawnSync(process.execPath, ['--check', copy], { env, stdio: 'ignore' }).status === 0
  } finally {
    rmSync(folder, { recursive: true })
  }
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
  const problems = definition ? checkCode(definition, file) : []
  if (definition && previous) problems.push(...checkChange(previous, definition))
  print(problems, file)
  // The digest covers the code only if its own digest is right
  if (definition && !problems.some(({ code }) => /^(code-|wrong-digest)/.test(code)))
    console.log(await digest(definition))
  const valid = definition && (previous || values.previous === undefined) && !problems.length
  process.exitCode = valid ? 0 : 1
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
