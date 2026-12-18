// Plain data in, English Gherkin out. No MDX evaluation, imports or network access.
const phases = ['Given', 'When', 'Then']
const ldKeys = ['$context', '$type', '$id']
const maxItems = 4096
const maxSize = 1024 * 1024
const maxLine = 16384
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
  check(Object.getPrototypeOf(value) === Array.prototype, 'Expected a plain list')
  check(value.length <= maxItems, 'Feature expansion limit exceeded')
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
      value.length <= maxLine &&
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

// Match only the selected host mappings. A predicate can supply a literal
// argument to a single phrase, never an operation or a new step keyword.
function scalar(value, type, at) {
  check(
    typeof value === type &&
      ['string', 'number', 'boolean'].includes(type) &&
      (type !== 'number' || Number.isFinite(value)),
    'Invalid ' + at
  )
  return type === 'string' ? text(value) : value
}

function predicateRegistry(vocabulary, predicates) {
  const byPhase = { given: new Map(), when: new Map(), then: new Map() }
  if (predicates === undefined) return byPhase
  record(predicates)
  for (const id of vocabulary) {
    if (!Object.hasOwn(predicates, id)) continue
    const selected = record(predicates[id], Object.keys(byPhase))
    for (const [phase, entries] of Object.entries(selected)) {
      for (const [name, definition] of Object.entries(record(entries))) {
        check(
          /^[a-zA-Z][\w.-]*$/.test(name) &&
            !['use', 'with'].includes(name) &&
            !Object.hasOwn(Object.prototype, name),
          'Invalid predicate name ' + name
        )
        check(!byPhase[phase].has(name), 'Ambiguous ' + phase + ' predicate ' + name)
        const { type, pattern } =
          typeof definition === 'string'
            ? { type: 'string', pattern: definition }
            : record(definition, ['type', 'pattern'])
        check(
          ['string', 'number', 'boolean'].includes(type) &&
            text(pattern)
              .match(/<[^<>]+>/g)
              ?.join('') === '<value>',
          'Expected a typed pattern with one <value> for ' + name
        )
        byPhase[phase].set(name, { type, pattern })
      }
    }
  }
  return byPhase
}

// Forward a whole argument without coercing a number or boolean to text.
function forward(value, lookup) {
  if (!lookup || typeof value !== 'string' || !/<[^<>]+>/.test(value)) return value
  const token = /^<([^<>]+)>$/.exec(value)
  check(token, 'Forward one complete assertion input')
  return lookup(token[1])
}

function bindAssertion(spec, ref, parent) {
  record(spec, [...ldKeys, 'inputs', 'then'])
  identity(spec, 'Assertion')
  const types = Object.hasOwn(spec, 'inputs') ? record(spec.inputs) : {}
  const names = Object.keys(types)
  const args = Object.hasOwn(ref, 'with') ? record(ref.with, names) : {}
  const bound = new Map()
  const unused = new Set(names)
  for (const name of names) {
    check(
      /^[a-zA-Z]\w*$/.test(name) && Object.hasOwn(args, name),
      'Missing assertion input ' + name
    )
    bound.set(name, scalar(forward(args[name], parent), types[name], 'assertion input ' + name))
  }
  function lookup(name) {
    check(bound.has(name), 'Missing assertion input ' + name)
    unused.delete(name)
    return bound.get(name)
  }
  return { lookup, unused }
}

function expander(vocabulary, { assertions, predicates }) {
  const registry = predicateRegistry(vocabulary, predicates)
  const stack = new Set()
  let references = 0
  let size = 0
  let steps = 0

  return function expand(phase, items) {
    const lines = []
    function emit(value) {
      size += text(value).length
      check(++steps <= maxItems && size <= maxSize, 'Feature expansion limit exceeded')
      lines.push(value)
    }

    function visit(value, lookup) {
      if (typeof value === 'string') {
        if (!lookup) return emit(value)
        let length = 0
        return emit(
          text(value).replace(/<([^<>]+)>/g, (_, name) => {
            const replacement = String(lookup(name))
            length += replacement.length
            check(length <= maxLine, 'Assertion expansion too large')
            return replacement
          })
        )
      }
      record(value)
      if (Object.hasOwn(value, 'use')) {
        check(phase === 'then', 'Assertions are only valid in then')
        record(value, ['use', 'with'])
        const key = text(value.use)
        check(
          /^[\w.-]+(?:\/[\w.-]+)*@\d+(?:\.\d+)*$/.test(key),
          'Expected versioned assertion ' + key
        )
        check(assertions && Object.hasOwn(assertions, key), 'Unknown assertion ' + key)
        check(!stack.has(key), 'Cyclic assertion ' + key)
        check(stack.size < 32 && ++references <= maxItems, 'Assertion expansion limit exceeded')
        dataKey(assertions, key)
        const spec = assertions[key]
        const binding = bindAssertion(spec, value, lookup)
        stack.add(key)
        for (const entry of many(spec.then)) visit(entry, binding.lookup)
        stack.delete(key)
        check(!binding.unused.size, 'Unused assertion input for ' + key)
        return
      }

      const names = Object.keys(value)
      check(names.length, 'Empty predicate')
      check(phase !== 'when' || names.length === 1, 'Order multiple actions in a when array')
      for (const name of names) {
        const definition = registry[phase].get(name)
        check(definition, 'Unknown ' + phase + ' predicate ' + name)
        const input = scalar(
          forward(value[name], lookup),
          definition.type,
          'predicate input ' + name
        )
        emit(definition.pattern.replace('<value>', () => String(input)))
      }
    }

    for (const value of many(items)) visit(value)
    return lines
  }
}

function scenarioSteps(item, expand) {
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
    const lines = expand(key, item[key])
    return lines.map((line, i) => (i ? 'And' : phase) + ' ' + text(line))
  })
}

function table(rows, placeholders, budget) {
  const columns = Object.keys(record(rows[0]))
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
        budget.remaining -= value.length * placeholders.get(key)
        check(budget.remaining >= 0, 'Examples expansion limit exceeded')
        return value
      })
    }),
  ].map((row) => row.map((value) => value.replace(/[\\|]/g, '\\$&')))
  const widths = columns.map((_, i) => cells.reduce((w, row) => Math.max(w, row[i].length), 0))
  check(cells.length * widths.reduce((w, n) => w + n + 3, 8) <= maxSize, 'Examples table too large')
  return cells.map((row) => '      | ' + row.map((v, i) => v.padEnd(widths[i])).join(' | ') + ' |')
}

/** Render a compact Feature, optionally with MDXLD identity, as standalone Gherkin. */
export function toGherkin(feature, options = {}) {
  record(feature, [...ldKeys, 'feature', 'vocabulary', 'scenarios'])
  identity(feature, 'Feature')
  const tags = list(feature.vocabulary).map((id) => {
    check(version.test(text(id)), 'Invalid vocabulary ' + id)
    return '@vocabulary(' + id.replace('@', ':') + ')'
  })
  check(new Set(tags).size === tags.length, 'Repeated vocabulary')
  const expand = expander(feature.vocabulary, options)
  const lines = [tags.join(' '), 'Feature: ' + text(feature.feature)]
  let size = lines[0].length + lines[1].length + 2
  let expandedSteps = 0
  const budget = { remaining: maxSize }
  for (const item of list(feature.scenarios)) {
    const start = lines.length
    const steps = scenarioSteps(item, expand)
    const name = text(item.scenario)
    // Bound the Cucumber expansion before allocating repeated example values.
    const template = [name, ...steps].join('\n')
    const placeholders = new Map()
    let fixed = template.length
    for (const [match, key] of template.matchAll(/<([^<>\n]+)>/g)) {
      placeholders.set(key, (placeholders.get(key) ?? 0) + 1)
      fixed -= match.length
    }
    const outline = Object.hasOwn(item, 'examples')
    const count = outline ? list(item.examples).length : 1
    budget.remaining -= fixed * count
    expandedSteps += steps.length * count
    check(budget.remaining >= 0 && expandedSteps <= maxItems, 'Feature expansion limit exceeded')
    lines.push('', (outline ? '  Scenario Outline: ' : '  Scenario: ') + name)
    for (const step of steps) lines.push('    ' + step)
    if (outline) lines.push('', '    Examples:', ...table(item.examples, placeholders, budget))
    else check(!placeholders.size, 'Missing Examples for ' + name)
    for (let i = start; i < lines.length; i++) size += lines[i].length + 1
    check(size <= maxSize, 'Feature expansion limit exceeded')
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
