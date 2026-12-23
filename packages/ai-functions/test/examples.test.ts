/** The files in examples/ must compile */
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, it } from 'vitest'

it('compiles the examples', () => {
  const folder = fileURLToPath(new URL('../examples/', import.meta.url))
  const files = readdirSync(folder)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => folder + name)
  const program = ts.createProgram(files, {
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    noUnusedLocals: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    types: ['node'],
  })
  const errors = files.flatMap((file) => {
    const source = program.getSourceFile(file)!
    return [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)]
  })
  expect(
    errors.map(({ file, start = 0, messageText }) => {
      const line = file!.getLineAndCharacterOfPosition(start).line + 1
      const name = file!.fileName.slice(folder.length)
      return `${name}:${line}: ${ts.flattenDiagnosticMessageText(messageText, '\n').slice(0, 200)}`
    })
  ).toEqual([])
}, 60_000)
