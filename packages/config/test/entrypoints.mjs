// Finds the WorkerEntrypoint classes that the packages define, by reading their source.
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

export const root = fileURLToPath(new URL('../../', import.meta.url))

// Handlers that the runtime calls. A class with only these offers no RPC API.
const handlers = ['constructor', 'fetch', 'email', 'queue', 'scheduled', 'tail', 'tailStream']
handlers.push('test', 'trace')

// https://developers.cloudflare.com/workers/runtime-apis/rpc/reserved-methods/
const reserved = ['alarm', 'dup', 'webSocketClose', 'webSocketError', 'webSocketMessage']

/** The WorkerEntrypoint classes in one source file, with their public instance methods. */
export function entrypointsIn(path, text) {
  const found = []
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)
  const visit = (node) => {
    const parent = ts.isClassLike(node) && node.heritageClauses?.find(isExtends)?.types[0]
    if (parent && parent.expression.getText().split('.').at(-1) === 'WorkerEntrypoint') {
      const methods = node.members.filter((member) => {
        const flags = ts.getCombinedModifierFlags(member)
        const hidden = ts.ModifierFlags.NonPublicAccessibilityModifier | ts.ModifierFlags.Static
        return (
          ts.isMethodDeclaration(member) &&
          !ts.isPrivateIdentifier(member.name) &&
          !(flags & hidden)
        )
      })
      found.push({
        path,
        name: node.name?.text ?? '(anonymous)',
        methods: methods.map((method) => method.name.getText()),
        deprecated: methods.filter(ts.getJSDocDeprecatedTag).map((method) => method.name.getText()),
      })
    }
    ts.forEachChild(node, visit)
  }
  const isExtends = (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword
  visit(source)
  return found
}

/** Whether the class offers an RPC API, as opposed to only handling events. */
export const isService = ({ methods }) => methods.some((name) => !handlers.includes(name))

/** What stops callers from using the class over a service binding, if anything does. */
export function violations(entrypoint) {
  const { path, name, methods, deprecated } = entrypoint
  if (!isService(entrypoint)) return []
  const problems = methods
    .filter((method) => reserved.includes(method))
    .map((method) => `${method}() is a reserved name`)
  if (!methods.includes('open')) {
    problems.push('has no open(), the method callers use over a service binding')
  }
  if (methods.includes('connect') && !deprecated.includes('connect')) {
    problems.push('connect() must be @deprecated: a service binding never calls it')
  }
  return problems.map((problem) => `${path} ${name}: ${problem}`)
}

const isSource = (path) => /\.[cm]?[jt]sx?$/.test(path) && !/\.(test|spec|d)\./.test(path)

/** Every source file and README of every package, relative to `root`. */
export const files = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .flatMap(({ name }) =>
    readdirSync(root + name, { withFileTypes: true }).flatMap((entry) => {
      if (entry.name === 'README.md') return [`${name}/README.md`]
      if (entry.name !== 'src') return []
      return readdirSync(`${root}${name}/src`, { recursive: true })
        .filter(isSource)
        .map((file) => `${name}/src/${file}`)
    })
  )

/** The WorkerEntrypoint classes of every package. */
export const entrypoints = files
  .filter((path) => !path.endsWith('.md'))
  .flatMap((path) => {
    const text = readFileSync(root + path, 'utf8')
    return text.includes('WorkerEntrypoint') ? entrypointsIn(path, text) : []
  })
