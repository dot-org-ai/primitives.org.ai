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

function loadPreset(preset) {
  const config = ts.parseJsonConfigFileContent(
    { extends: `./typescript/${preset}.json`, files: ['example.ts'] },
    ts.sys,
    fileURLToPath(new URL('.', import.meta.url))
  )
  if (config.errors.length)
    throw new Error(config.errors.map((error) => error.messageText).join('\n'))
  return typeProbe(import.meta.url, programs, {
    compilerOptions: config.options,
    rejectionCodes: [2322, 2375, 2584],
  })
}

export default [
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
