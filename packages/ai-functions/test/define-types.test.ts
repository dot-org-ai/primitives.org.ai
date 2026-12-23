/** The types of defineFunction() and define.*(): TypeScript checks test/types/define.ts */
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, it } from 'vitest'

it('derives the types from the schemas', () => {
  const file = fileURLToPath(new URL('./types/define.ts', import.meta.url))
  const program = ts.createProgram([file], {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
  })
  const source = program.getSourceFile(file)!
  const errors = [
    ...program.getSyntacticDiagnostics(source),
    ...program.getSemanticDiagnostics(source),
  ]
  expect(
    errors.map(({ start = 0, messageText }) => {
      const { line } = source.getLineAndCharacterOfPosition(start)
      return `${line + 1}: ${ts.flattenDiagnosticMessageText(messageText, '\n')}`
    })
  ).toEqual([])
}, 60_000)
