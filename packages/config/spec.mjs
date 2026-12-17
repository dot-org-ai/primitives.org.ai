import { fileURLToPath, URL } from 'node:url'
import ts from 'typescript'
import { typeProbe } from '../digital-specs/test/type-probe.mjs'

const programs = {
  checked: "declare const names: string[]; const name: string = names[0] ?? 'Guest'",
  unchecked: 'declare const names: string[]; const name: string = names[0]',
  optional: 'const user: { email?: string } = { email: undefined }',
  nullable: 'const name: string = null',
  browser: 'document.title = "Home"',
}
const presets = ['base', 'library', 'react']
const probes = new Map()

function loadPreset(preset, examples = programs, rejectionCodes = [2322, 2375, 2584]) {
  const config = ts.parseJsonConfigFileContent(
    { extends: `./typescript/${preset}.json`, files: ['example.ts'] },
    ts.sys,
    fileURLToPath(new URL('.', import.meta.url))
  )
  if (config.errors.length)
    throw new Error(config.errors.map((error) => error.messageText).join('\n'))
  return typeProbe(import.meta.url, examples, {
    compilerOptions: config.options,
    rejectionCodes,
  })
}

const contract = {
  typedImport:
    "import type { CompilerOptions } from 'typescript'; const options: CompilerOptions = {}",
  valueImport: "import { CompilerOptions } from 'typescript'; const options: CompilerOptions = {}",
  explicit: 'class Task { run() {} } class Build extends Task { override run() {} }',
  implicit: 'class Task { run() {} } class Build extends Task { run() {} }',
  total: 'function canPublish(grant: boolean) { if (grant) return true; return false }',
  partial: 'function canPublish(grant: boolean) { if (grant) return true }',
}
const checks = new Map()

export default [
  {
    id: 'portable-handler',
    given: 'a typed handler shared across a builder and worker deployments',
    when: 'it imports a declaration, replaces a method or decides whether to publish',
    then: 'every preset requires type-only imports, explicit overrides and a return path for each branch',
    domains: { preset: presets, program: Object.keys(contract) },
    model: ({ program }) => ['typedImport', 'explicit', 'total'].includes(program),
    observe({ preset, program }) {
      if (!checks.has(preset)) checks.set(preset, loadPreset(preset, contract, [1484, 4114, 7030]))
      return checks.get(preset)(program)
    },
  },
  {
    id: 'strict-presets',
    given: 'a TypeScript project using a shared preset',
    when: 'the project checks a lookup, a missing value or browser code',
    then: 'all presets require safe values and only the React preset provides the DOM',
    domains: { preset: presets, program: Object.keys(programs) },
    model: ({ preset, program }) =>
      program === 'checked' || (program === 'browser' && preset === 'react'),
    observe: async ({ preset, program }) => {
      if (!probes.has(preset)) probes.set(preset, loadPreset(preset))
      return probes.get(preset)(program)
    },
  },
]
