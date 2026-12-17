import { dialects, generateMessages } from '@cucumber/gherkin'
import { IdGenerator, SourceMediaType } from '@cucumber/messages'
import { bindBehavior } from '@graphdl/core/behavior'
import { fromDocument, toGherkin } from './feature.mjs'

export { fromDocument, toGherkin }
export { verify } from './verify.mjs'

const phases = { Context: 'given', Action: 'when', Outcome: 'then' }

// Host-supplied vocabulary data. Literal delimiters only, no user code or regexes.
function matcher({ phase, pattern, op }) {
  if (
    !['given', 'when', 'then'].includes(phase) ||
    typeof pattern !== 'string' ||
    !pattern.trim() ||
    typeof op !== 'string' ||
    !op.trim()
  )
    throw Error('Invalid vocabulary step')
  const parts = pattern.split(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/)
  const literals = parts.filter((_, i) => i % 2 === 0)
  const keys = parts.filter((_, i) => i % 2 === 1)
  if (
    new Set(keys).size !== keys.length ||
    literals.some((x) => /[{}]/.test(x)) ||
    literals.slice(1, -1).includes('')
  )
    throw Error('Invalid placeholder in ' + pattern)
  return (step) => {
    const { text } = step
    if (step.phase !== phase || !text.startsWith(literals[0])) return null
    let pos = literals[0].length
    const fields = []
    for (let i = 0; i < keys.length; i++) {
      const separator = literals[i + 1]
      const end =
        i === keys.length - 1 ? text.length - separator.length : text.indexOf(separator, pos)
      if (end <= pos || !text.startsWith(separator, end)) return null
      if (i < keys.length - 1 && text.indexOf(separator, end + 1) !== -1) {
        throw Error('Ambiguous field delimiter in ' + text)
      }
      const value = text.slice(pos, end)
      if (value.trim() !== value) return null
      fields.push([keys[i], value])
      pos = end + separator.length
    }
    return pos === text.length ? { phase, op, args: Object.fromEntries(fields) } : null
  }
}

function vocabularyBinding({ id, steps }) {
  if (
    typeof id !== 'string' ||
    !/^[\w.-]+@\d+(?:\.\d+)*$/.test(id) ||
    !Array.isArray(steps) ||
    !steps.length
  )
    throw Error('Expected a versioned vocabulary with steps')
  const patterns = steps.map(matcher)
  return {
    name: id,
    bind(step) {
      let result = null
      for (const match of patterns) {
        const item = match(step)
        if (!item) continue
        if (result) throw Error('Line ' + step.line + ': ambiguous step ' + step.text)
        result = item
      }
      return result
    },
  }
}

// A host such as MDXE can pass its already expanded scenarios with original source lines.
export function compileCases({ uri, cases, documents }, { vocabulary }) {
  for (const document of documents ?? []) checkFeature(document.ast?.feature, uri)
  const selected = Array.isArray(vocabulary) ? vocabulary : [vocabulary]
  const bindings = selected.map(vocabularyBinding)
  if (!bindings.length) throw Error('Missing vocabulary')
  for (const c of cases) {
    if (
      c.scenarioLine !== undefined &&
      (!Number.isSafeInteger(c.scenarioLine) || c.scenarioLine < 1)
    )
      throw Error(uri + ':' + c.line + ': invalid scenario line')
    if (!c.tags.some((t) => t.startsWith('@vocabulary(')))
      throw Error(uri + ':' + c.line + ': missing vocabulary selector')
    for (const step of c.steps) {
      if (step.table !== undefined || step.docString !== undefined)
        throw Error(uri + ':' + step.line + ': unsupported step argument')
      if (c.exampleLine && /<[^<>]+>/.test(step.text))
        throw Error(uri + ':' + step.line + ': unresolved example placeholder')
    }
  }
  const plan = bindBehavior({ uri, cases }, bindings)
  return {
    ...plan,
    // The author can propose a policy. Only the verifier resolves the approved policy.
    cases: plan.cases.map((c, i) => ({
      ...c,
      scenarioLine: cases[i].scenarioLine ?? c.line,
      proposedPolicy: c.tags.includes('@warn') ? 'warn' : 'required',
    })),
    vocabulary: Array.isArray(vocabulary) ? bindings.map((b) => b.name) : vocabulary.id,
  }
}

function parseSource(source, uri, includePickles) {
  const messages = generateMessages(source, uri, SourceMediaType.TEXT_X_CUCUMBER_GHERKIN_PLAIN, {
    newId: IdGenerator.incrementing(),
    includeGherkinDocument: true,
    includePickles,
  })
  let document
  const pickles = []
  for (const { gherkinDocument, pickle, parseError } of messages) {
    if (parseError)
      throw Error(uri + ':' + parseError.source.location?.line + ': ' + parseError.message)
    if (gherkinDocument) document = gherkinDocument
    if (pickle) pickles.push(pickle)
  }
  return { document, pickles }
}

/** Project source declarations without expanding outline rows. */
export function fromGherkin(source, { uri = 'spec.feature' } = {}) {
  const { document } = parseSource(source, uri, false)
  checkFeature(document?.feature, uri)
  return fromDocument(document)
}

/** Reuse the existing compiler. Locations refer to the generated Gherkin. */
export function compileStructuredFeature(data, { uri, vocabulary, assertions, predicates }) {
  return compileFeature(toGherkin(data, { assertions, predicates }), { uri, vocabulary })
}

/** Compile standalone Gherkin. This profile rejects unhandled declaration text. */
export function compileFeature(source, { uri = 'spec.feature', vocabulary }) {
  const { document, pickles } = parseSource(source, uri, true)
  if (!document?.feature || !pickles.length) throw Error(uri + ': no executable examples')
  const lines = checkFeature(document.feature, uri)
  const cases = pickles.map((p) => ({
    name: p.name,
    line: p.location.line,
    scenarioLine: lines.get(p.astNodeIds[0]),
    ...(p.astNodeIds.length > 1 ? { exampleLine: p.location.line } : {}),
    tags: p.tags.map((t) => t.name),
    steps: p.steps.map((s) => {
      const line = lines.get(s.astNodeIds[0])
      if (s.argument) throw Error(uri + ':' + line + ': unsupported step argument')
      return { line, text: s.text, phase: phases[s.type] ?? 'unknown' }
    }),
  }))
  return compileCases({ uri, cases }, { vocabulary })
}

function checkFeature(feature, uri) {
  if (!feature) throw Error(uri + ': expected a Gherkin feature')
  const lines = new Map()
  const outlines = dialects[feature.language]?.scenarioOutline ?? []
  function visit(node) {
    if (node.id) lines.set(node.id, node.location.line)
    if (node.description?.trim())
      throw Error(uri + ':' + node.location.line + ': unhandled description or declaration')
    if (node.steps && !node.steps.length)
      throw Error(uri + ':' + node.location.line + ': empty scenario or background')
    if (outlines.includes(node.keyword) && !node.examples?.length)
      throw Error(uri + ':' + node.location.line + ': missing Examples')
    for (const step of node.steps ?? []) lines.set(step.id, step.location.line)
    for (const example of node.examples ?? []) {
      if (!example.tableBody.length)
        throw Error(uri + ':' + example.location.line + ': empty Examples')
      const headers = example.tableHeader.cells.map((c) => c.value)
      if (headers.includes('') || new Set(headers).size !== headers.length)
        throw Error(uri + ':' + example.location.line + ': invalid Examples headers')
      visit(example)
    }
    for (const child of node.children ?? []) visit(child.rule ?? child.background ?? child.scenario)
  }
  visit(feature)
  return lines
}
