import { PRIMITIVE_TYPES } from './dependency-graph.js'
import { GENERIC_TYPES, TYPE_ALIASES } from './graph.js'
import type { ParsedField, ParsedGraph } from './types.js'

/**
 * Bind named scalar fields after parsing. Only a bare, inferred relation is
 * eligible. Explicit links, metadata and the caller's graph remain intact.
 * The host owns the meaning and validation of each named refinement.
 */
export function bindScalarTypes<T extends { readonly base: string }>(
  graph: ParsedGraph,
  types: Readonly<Record<string, T>>
): ParsedGraph {
  const resolved = new Map<string, string>()
  for (const name of Object.keys(types)) {
    if (graph.entities.has(name)) throw new TypeError('Ambiguous Noun and named type ' + name)
    const lower = name.toLowerCase()
    if (
      !/^[A-Z]\w*$/.test(name) ||
      PRIMITIVE_TYPES.has(lower) ||
      Object.hasOwn(TYPE_ALIASES, lower)
    )
      throw new TypeError('Invalid scalar name ' + name)
    const path = new Set<string>()
    let base = name
    while (Object.hasOwn(types, base) && !resolved.has(base)) {
      if (path.has(base)) throw new TypeError('Missing or cyclic type ' + base)
      path.add(base)
      base = types[base]!.base
    }
    base = resolved.get(base) ?? (Object.hasOwn(TYPE_ALIASES, base) ? TYPE_ALIASES[base]! : base)
    if (
      !PRIMITIVE_TYPES.has(base) ||
      GENERIC_TYPES.has(base) ||
      ['array', 'object', 'json'].includes(base)
    )
      throw new TypeError('Unknown or non-scalar base ' + base + ' for ' + name)
    for (const item of path) resolved.set(item, base)
  }
  function bind(field: ParsedField): ParsedField {
    if (field.scalarType !== undefined) {
      const { scalarType, ...raw } = field
      const type = resolved.get(scalarType)
      if (type) return { ...field, type }
      return { ...raw, type: scalarType, isRelation: true, relatedType: scalarType }
    }
    const type = resolved.get(field.type)
    if (!type || !field.isRelation || field.operator || field.backref !== undefined) return field
    const { relatedType: _target, ...rest } = field
    return { ...rest, type, scalarType: field.type, isRelation: false }
  }
  const entities = new Map(graph.entities)
  for (const [name, entity] of graph.entities) {
    const fields = new Map(entity.fields)
    for (const [key, field] of entity.fields) fields.set(key, bind(field))
    entities.set(name, { ...entity, fields })
  }
  return { ...graph, entities }
}
