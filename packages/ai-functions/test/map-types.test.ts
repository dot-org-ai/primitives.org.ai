/** The type of what `.map()` gives. Vitest does not check types, so this asks the compiler. */
import { resolve } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

const FILE = resolve(import.meta.dirname, 'map-types.fixture.ts')

it('gives the values of the promises that the callback returns', () => {
  const { options } = ts.parseJsonConfigFileContent(
    ts.readConfigFile(resolve(import.meta.dirname, '../tsconfig.json'), ts.sys.readFile).config,
    ts.sys,
    resolve(import.meta.dirname, '..')
  )
  const program = ts.createProgram([FILE], { ...options, noEmit: true, rootDir: undefined })
  const file = program.getSourceFile(FILE)
  const problems = [
    ...program.getSemanticDiagnostics(file),
    ...program.getSyntacticDiagnostics(file),
  ]
  expect(
    problems.map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, ' '))
  ).toEqual([])
})
