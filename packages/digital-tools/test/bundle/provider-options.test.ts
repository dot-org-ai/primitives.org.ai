/**
 * A provider reads or refuses every option of its methods. The option types are for all providers,
 * so the compiler does not notice one that a provider ignores.
 */
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../', import.meta.url))
const config = ts.getParsedCommandLineOfConfigFile(
  `${root}tsconfig.json`,
  {},
  { ...ts.sys, onUnRecoverableConfigFileDiagnostic: (error) => expect.fail(String(error)) }
)!
const program = ts.createProgram(config.fileNames, config.options)
const checker = program.getTypeChecker()

/** The code of `this.send()`, for which the compiler only gives the interface */
function ownMethod({ expression }: ts.CallExpression): ts.MethodDeclaration | undefined {
  if (!ts.isPropertyAccessExpression(expression)) return undefined
  if (expression.expression.kind !== ts.SyntaxKind.ThisKeyword) return undefined
  const provider = ts.findAncestor(expression, ts.isObjectLiteralExpression)
  return provider?.properties.find(
    (property): property is ts.MethodDeclaration =>
      ts.isMethodDeclaration(property) && property.name.getText() === expression.name.text
  )
}

/** The fields that a function reads from a parameter, or `undefined` if it passes on all of it */
function fieldsRead(fn: ts.FunctionLikeDeclaration, name: ts.BindingName): Set<string> | undefined {
  const read = new Set<string>()
  let all = false

  const take = ({ elements }: ts.ObjectBindingPattern) => {
    for (const field of elements) {
      if (field.dotDotDotToken) all = true
      else read.add((field.propertyName ?? field.name).getText())
    }
  }
  if (ts.isObjectBindingPattern(name)) {
    take(name)
    return all ? undefined : read
  }
  const symbol = checker.getSymbolAtLocation(name)

  const use = (node: ts.Identifier) => {
    let whole: ts.Node = node
    const skip = (parent: ts.Node) =>
      ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      // `options ?? {}`
      (ts.isBinaryExpression(parent) &&
        parent.left === whole &&
        ['??', '||'].includes(parent.operatorToken.getText()))
    while (skip(whole.parent)) whole = whole.parent
    const { parent } = whole

    if (ts.isPropertyAccessExpression(parent)) read.add(parent.name.text)
    else if (ts.isVariableDeclaration(parent) && ts.isObjectBindingPattern(parent.name))
      take(parent.name)
    else if (ts.isCallExpression(parent)) {
      if (parent.expression.getText() === 'refuseOptions') {
        const names = parent.arguments[2] as ts.ArrayLiteralExpression
        for (const refused of names.elements) read.add((refused as ts.StringLiteral).text)
        return
      }
      const called = ownMethod(parent) ?? checker.getResolvedSignature(parent)?.declaration
      const given = called?.parameters[parent.arguments.indexOf(whole as ts.Expression)]?.name
      const inner =
        given && called && 'body' in called && called.body
          ? fieldsRead(called as ts.FunctionLikeDeclaration, given)
          : undefined
      if (inner) inner.forEach((field) => read.add(field))
      else all = true
    } else if (ts.isIfStatement(parent) || ts.isPrefixUnaryExpression(parent)) return
    else all = true
  }

  const visit = (node: ts.Node) => {
    if (ts.isIdentifier(node) && node !== name && checker.getSymbolAtLocation(node) === symbol)
      use(node)
    ts.forEachChild(node, visit)
  }
  visit(fn.body!)
  return all ? undefined : read
}

/** The same for a parameter that is a list, from the loops and the callbacks that get its items */
function itemFieldsRead(fn: ts.MethodDeclaration, name: ts.Identifier): Set<string> | undefined {
  const symbol = checker.getSymbolAtLocation(name)
  const read: Array<Set<string> | undefined> = []
  const visit = (node: ts.Node) => {
    const isList = (item: ts.Node) =>
      ts.isIdentifier(item) && checker.getSymbolAtLocation(item) === symbol
    if (ts.isForOfStatement(node) && isList(node.expression)) {
      const [item] = (node.initializer as ts.VariableDeclarationList).declarations
      read.push(fieldsRead(fn, item!.name))
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      isList(node.expression.expression)
    ) {
      const callback = node.arguments[0]
      const isFunction =
        callback && (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
      const item = isFunction ? callback.parameters[0] : undefined
      // A callback without a parameter only counts the items
      const none = new Set<string>()
      read.push(isFunction ? (item ? fieldsRead(callback, item.name) : none) : undefined)
    }
    ts.forEachChild(node, visit)
  }
  visit(fn.body!)
  if (read.length === 0 || read.includes(undefined)) return undefined
  return new Set(read.flatMap((fields) => [...fields!]))
}

it('every provider reads or refuses all options', () => {
  const ignored: string[] = []
  const passedOn: string[] = []
  let checked = 0
  let lists = 0

  for (const file of program.getSourceFiles()) {
    const path = file.fileName.split('/src/providers/')[1]
    if (!path?.includes('/') || !file.fileName.startsWith(root)) continue
    const visit = (node: ts.Node) => {
      // initialize() takes the settings of a provider, which are open
      if (ts.isMethodDeclaration(node) && node.body && node.name.getText() !== 'initialize') {
        for (const parameter of node.parameters) {
          if (!ts.isIdentifier(parameter.name)) continue
          const given = checker.getNonNullableType(checker.getTypeAtLocation(parameter))
          const item = checker.isArrayType(given)
            ? checker.getTypeArguments(given as ts.TypeReference)[0]
            : undefined
          const type = item ?? given
          const [first] = type.getProperties()
          // Only types of options, which types.ts has for all providers
          if (!first?.declarations?.[0]?.getSourceFile().fileName.endsWith('/providers/types.ts'))
            continue
          checked++
          if (item) lists++
          const where = `${path} ${node.name.getText()}(${parameter.name.text})`
          const read = item
            ? itemFieldsRead(node, parameter.name)
            : fieldsRead(node, parameter.name)
          if (!read) {
            passedOn.push(where)
            continue
          }
          const missing = type.getProperties().filter(({ name }) => !read.has(name))
          if (missing.length)
            ignored.push(`${where}: ${missing.map(({ name }) => name).join(', ')}`)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(file)
  }

  expect(checked).toBeGreaterThan(80)
  expect(lists).toBeGreaterThan(0)
  expect(ignored).toEqual([])
  // Empty as long as this test understands how they are read
  expect(passedOn).toEqual([])
})
