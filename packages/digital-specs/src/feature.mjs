// Plain data in, English Gherkin out. No MDX evaluation, imports or network access.
const phases = ['Given', 'When', 'Then']
const ldKeys = ['$context', '$type', '$id']
const version = /^[\w.-]+@\d+(?:\.\d+)*$/

function check(condition, message) {
  if (!condition) throw Error(message)
}

function dataKey(value, key) {
  const property = Object.getOwnPropertyDescriptor(value, key)
  check(
    property?.enumerable && Object.hasOwn(property, 'value'),
    'Expected enumerable data properties'
  )
}

function record(value, allowed) {
  check(value && typeof value === 'object' && !Array.isArray(value), 'Expected an object')
  const prototype = Object.getPrototypeOf(value)
  check(prototype === null || prototype === Object.prototype, 'Expected a plain object')
  for (const key of Reflect.ownKeys(value)) {
    check(
      typeof key === 'string' && (!allowed || allowed.includes(key)),
      'Unexpected key ' + String(key)
    )
    dataKey(value, key)
  }
  return value
}

function list(value) {
  check(Array.isArray(value) && value.length, 'Expected a nonempty list')
  check(Reflect.ownKeys(value).length === value.length + 1, 'Expected a dense list')
  for (let i = 0; i < value.length; i++) dataKey(value, i)
  return value
}

function many(value) {
  return Array.isArray(value) ? list(value) : [value]
}

function text(value) {
  check(
    typeof value === 'string' &&
      value &&
      value === value.trim() &&
      !/[\r\n\u2028\u2029\0]/u.test(value),
    'Expected one nonempty line'
  )
  return value
}

function identity(value, type) {
  if (!ldKeys.some((k) => Object.hasOwn(value, k))) return
  check(
    value.$context === 'https://schema.org.ai' && value.$type === type,
    'Expected MDXLD ' + type + ' with $context https://schema.org.ai'
  )
  check(
    typeof value.$id === 'string' && !/\s/.test(value.$id) && URL.canParse(value.$id),
    'Expected an absolute MDXLD $id'
  )
}

// Only the host supplies assertion templates. A reference can contribute Then
// text, never a new step keyword, executable operation, policy or verdict.
function assertionLines(value, assertions) {
  if (typeof value === 'string') return [text(value)]
  const ref = record(value, ['use', 'with'])
  const key = text(ref.use)
  check(/^[\w.-]+(?:\/[\w.-]+)*@\d+(?:\.\d+)*$/.test(key), 'Expected versioned assertion ' + key)
  check(assertions && Object.hasOwn(assertions, key), 'Unknown assertion ' + key)
  dataKey(assertions, key)
  const spec = record(assertions[key], [...ldKeys, 'inputs', 'then'])
  identity(spec, 'Assertion')
  const types = Object.hasOwn(spec, 'inputs') ? record(spec.inputs) : {}
  const names = Object.keys(types)
  const args = Object.hasOwn(ref, 'with') ? record(ref.with, names) : {}
  for (const name of names) {
    const type = types[name]
    check(
      /^[a-zA-Z]\w*$/.test(name) &&
        ['boolean', 'number', 'string'].includes(type) &&
        Object.hasOwn(args, name) &&
        typeof args[name] === type &&
        (type !== 'number' || Number.isFinite(args[name])),
      'Invalid assertion input ' + name
    )
    if (type === 'string') text(args[name])
  }
  const used = new Set()
  const lines = many(spec.then).map((line) =>
    text(line).replace(/<([^<>]+)>/g, (_, name) => {
      check(Object.hasOwn(args, name), 'Missing assertion input ' + name)
      used.add(name)
      return String(args[name])
    })
  )
  check(used.size === names.length, 'Unused assertion input for ' + key)
  return lines
}

function scenarioSteps(item, assertions) {
  const ordered = Object.hasOwn(item, 'steps')
  record(item, ['scenario', 'examples', ...(ordered ? ['steps'] : ['given', 'when', 'then'])])
  if (ordered) {
    let phase
    const steps = list(item.steps).map((step) => {
      const word = /^(Given|When|Then|And|But) \S/.exec(text(step))?.[1]
      check(word, 'Expected an English Gherkin step')
      if (word === 'Given')
        check(!phase || phase === 'Given', 'Given must precede actions and assertions')
      if (phases.includes(word)) phase = word
      check(phase, 'Unexpected leading conjunction')
      return step
    })
    check(phase === 'Then', 'Each case must end with a Then assertion')
    return steps
  }
  return phases.flatMap((phase) => {
    const key = phase.toLowerCase()
    if (!Object.hasOwn(item, key)) {
      check(phase !== 'Then', 'Missing then assertion')
      return []
    }
    const group = many(item[key])
    const lines =
      phase === 'Then' ? group.flatMap((v) => assertionLines(v, assertions)) : group.map(text)
    return lines.map((line, i) => (i ? 'And' : phase) + ' ' + text(line))
  })
}

function table(rows, placeholders) {
  const columns = Object.keys(record(list(rows)[0]))
  check(
    columns.length &&
      columns.length === placeholders.size &&
      columns.every((key) => placeholders.has(text(key))),
    'Examples columns must match scenario placeholders'
  )
  const cells = [
    columns,
    ...rows.map((row) => {
      record(row, columns)
      return columns.map((key) => {
        check(Object.hasOwn(row, key), 'Missing Examples column ' + key)
        const value = row[key]
        check(value === '' || !/<[^<>]+>/.test(text(value)), 'Nested example placeholder')
        return value
      })
    }),
  ].map((row) => row.map((value) => value.replace(/[\\|]/g, '\\$&')))
  const widths = columns.map((_, i) => cells.reduce((w, row) => Math.max(w, row[i].length), 0))
  return cells.map((row) => '      | ' + row.map((v, i) => v.padEnd(widths[i])).join(' | ') + ' |')
}

/** Render a compact Feature, optionally with MDXLD identity, as standalone Gherkin. */
export function toGherkin(feature, { assertions } = {}) {
  record(feature, [...ldKeys, 'feature', 'vocabulary', 'scenarios'])
  identity(feature, 'Feature')
  const tags = list(feature.vocabulary).map((id) => {
    check(version.test(text(id)), 'Invalid vocabulary ' + id)
    return '@vocabulary(' + id.replace('@', ':') + ')'
  })
  check(new Set(tags).size === tags.length, 'Repeated vocabulary')
  const lines = [tags.join(' '), 'Feature: ' + text(feature.feature)]
  for (const item of list(feature.scenarios)) {
    const steps = scenarioSteps(item, assertions)
    const name = text(item.scenario)
    const placeholders = new Set(
      [...[name, ...steps].join('\n').matchAll(/<([^<>\n]+)>/g)].map((m) => m[1])
    )
    const outline = Object.hasOwn(item, 'examples')
    lines.push('', (outline ? '  Scenario Outline: ' : '  Scenario: ') + name)
    for (const step of steps) lines.push('    ' + step)
    if (outline) lines.push('', '    Examples:', ...table(item.examples, placeholders))
    else check(!placeholders.size, 'Missing Examples for ' + name)
  }
  return lines.join('\n') + '\n'
}

// Use shorthand only if it preserves all step keywords and their order.
function compactSteps(steps) {
  const ordered = {
    steps: list(steps).map((step) => {
      check(!step.docString && !step.dataTable, 'Unsupported step argument')
      return step.keyword.trim() + ' ' + text(step.text)
    }),
  }
  const grouped = {}
  let previous = -1
  for (const step of steps) {
    const keyword = step.keyword.trim()
    if (keyword !== 'And') {
      const next = phases.indexOf(keyword)
      if (next <= previous) return ordered
      previous = next
    }
    if (previous < 0) return ordered
    const key = phases[previous].toLowerCase()
    if (!grouped[key]) grouped[key] = step.text
    else if (Array.isArray(grouped[key])) grouped[key].push(step.text)
    else grouped[key] = [grouped[key], step.text]
  }
  return grouped
}

/** Project the supported subset of a Cucumber GherkinDocument before expansion. */
export function fromDocument({ feature }) {
  check(feature?.language === 'en' && !feature.description, 'Expected a simple English feature')
  const result = {
    feature: feature.name,
    vocabulary: feature.tags.map(({ name }) => {
      const match = /^@vocabulary\(([\w.-]+):(\d+(?:\.\d+)*)\)$/.exec(name)
      check(match, 'Unsupported feature tag ' + name)
      return match[1] + '@' + match[2]
    }),
    scenarios: feature.children.map(({ scenario: s }) => {
      check(
        s && !s.description && !s.tags.length,
        'Expected untagged scenarios without rules or backgrounds'
      )
      const item = { scenario: s.name, ...compactSteps(s.steps) }
      if (s.keyword === 'Scenario' && !s.examples.length) return item
      check(
        s.keyword === 'Scenario Outline' && s.examples.length === 1,
        'Expected one Examples table per outline'
      )
      const [e] = s.examples
      check(!e.name && !e.description && !e.tags.length, 'Expected plain Examples')
      const columns = e.tableHeader.cells.map((c) => text(c.value))
      check(new Set(columns).size === columns.length, 'Duplicate Examples headers')
      item.examples = e.tableBody.map((row) => {
        check(row.cells.length === columns.length, 'Inconsistent Examples row')
        return Object.fromEntries(columns.map((key, i) => [key, row.cells[i].value]))
      })
      return item
    }),
  }
  toGherkin(result)
  return result
}
