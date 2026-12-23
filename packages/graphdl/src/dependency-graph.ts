/**
 * Dependency Graph - builds and manages type dependencies for cascade generation
 *
 * This module provides:
 * - Graph construction from parsed schema relationships
 * - Topological sorting for correct generation order
 * - Cycle detection with clear error messages
 * - Parallel group identification for concurrent generation
 *
 * @packageDocumentation
 */

import type { ParsedField, ParsedGraph, RelationshipOperator } from './types.js'

// =============================================================================
// Types
// =============================================================================

/**
 * A node in the schema dependency graph representing an entity type
 */
export interface DependencyNode {
  /** Type name */
  name: string
  /** Types this node depends on (hard dependencies from -> and <-) */
  dependsOn: string[]
  /** Types that depend on this node */
  dependedOnBy: string[]
  /** Types this node softly depends on: from ~> and <~, optional fields, lists, and unions of several types */
  softDependsOn: string[]
}

/**
 * An edge in the dependency graph representing a relationship
 */
export interface DependencyEdge {
  /** Source type */
  from: string
  /** Target type */
  to: string
  /** Whether this is an array relationship */
  isArray: boolean
  /** The operator used: ->, ~>, <-, <~ */
  operator: RelationshipOperator
  /** Field name (may include ? suffix for optional fields) */
  fieldName: string
  /** Set if the field can have one of several types, so that a record needs only one of them */
  isUnion?: true
  /** Set for the other side of a reference: `Person.deals` for `owner: '->Person.deals'` in `Deal` */
  isBackReference?: true
}

/**
 * The complete dependency graph structure
 */
export interface DependencyGraph {
  /** Map of type name to node */
  nodes: Record<string, DependencyNode>
  /** All edges in the graph */
  edges: DependencyEdge[]
}

// =============================================================================
// Constants
// =============================================================================

/**
 * Primitive types that don't create dependencies
 *
 * These types are leaf values and do not reference other entity types.
 * Includes precision numeric types, temporal types, and binary types for
 * compatibility with IceType, Apache Iceberg, Parquet, ClickHouse, and DuckDB.
 *
 * @remarks
 * When checking if a field type is a primitive, use `PRIMITIVE_TYPES.has(type)`.
 * Non-primitive types (PascalCase names) are treated as entity references.
 * Type aliases (e.g., `bool` -> `boolean`) are resolved in `parseField()`.
 */
export const PRIMITIVE_TYPES = new Set([
  // Text types
  'string',
  'text',
  'markdown',
  'url',
  'email',
  // Numeric types
  'number',
  'int',
  'long',
  'bigint',
  'float',
  'double',
  'decimal',
  // Boolean
  'boolean',
  // Date/time types
  'date',
  'datetime',
  'timestamp',
  'timestamptz',
  'time',
  // Identifier types
  'uuid',
  // Binary types
  'binary',
  // Parametric types (also usable without parameters)
  'varchar',
  'char',
  'fixed',
  // Generic types (container/wrapper types)
  'map',
  'struct',
  'enum',
  'ref',
  'list',
  // Structured types
  'json',
  'object',
  'array',
])

// =============================================================================
// Errors
// =============================================================================

/**
 * Error thrown when a circular dependency is detected
 */
export class CircularDependencyError extends Error {
  /** The path of types that form the cycle */
  public readonly cyclePath: string[]

  constructor(cyclePath: string[]) {
    const cycleStr = cyclePath.join(' -> ')
    super(`Circular dependency detected: ${cycleStr}`)
    this.name = 'CircularDependencyError'
    this.cyclePath = cyclePath
  }
}

// =============================================================================
// Graph Construction
// =============================================================================

/**
 * Whether a list is only the other side of a reference, as `Person.deals` for `'->Person.deals'`.
 * The record with the reference needs the other one, and not the other way round.
 */
function isBackReference(schema: ParsedGraph, type: string, field: ParsedField): boolean {
  if (field.operator || !field.isArray || !field.relatedType || !field.backref) return false
  const reference = schema.entities.get(field.relatedType)?.fields.get(field.backref)
  if (reference?.backref !== field.name) return false
  if (!(reference.unionTypes ?? [reference.relatedType]).includes(type)) return false
  // Two lists without an operator do not show which one is the reference
  if (!reference.operator) return !reference.isArray
  return reference.operator === '->' || reference.operator === '~>'
}

/**
 * Build a dependency graph from a parsed graph schema
 *
 * A union such as `->Person|Company` has an edge to each of its types. They are soft dependencies,
 * because a record needs only one of them. A `->` list is a soft one too, because it can be empty.
 * The list of a back reference is no dependency: `Person.deals` for `'->Person.deals'` in `Deal`.
 *
 * @param schema - The parsed graph from Graph()
 * @returns The dependency graph with nodes and edges
 */
export function buildDependencyGraph(schema: ParsedGraph): DependencyGraph {
  const nodes: Record<string, DependencyNode> = {}
  const edges: DependencyEdge[] = []

  // Initialize nodes for all entity types
  for (const [typeName] of schema.entities) {
    nodes[typeName] = {
      name: typeName,
      dependsOn: [],
      dependedOnBy: [],
      softDependsOn: [],
    }
  }

  // Process fields to build edges
  for (const [typeName, entity] of schema.entities) {
    for (const [fieldName, field] of entity.fields) {
      // Skip non-relation fields
      if (!field.isRelation || !field.relatedType) continue

      const targets = field.unionTypes ?? [field.relatedType]
      const isUnion = targets.length > 1
      const operator = field.operator ?? '->'
      const isArray = field.isArray
      const isSoft = operator === '~>' || operator === '<~'
      const isBackward = operator === '<-' || operator === '<~'
      const isOptionalField = field.isOptional
      const isInverse = isBackReference(schema, typeName, field)

      for (const target of targets) {
        // Skip primitive types
        if (PRIMITIVE_TYPES.has(target)) continue

        // Add edge (mark optional in fieldName for cycle detection)
        edges.push({
          from: typeName,
          to: target,
          isArray,
          operator,
          fieldName: isOptionalField ? `${fieldName}?` : fieldName,
          ...(isUnion && { isUnion }),
          ...(isInverse && { isBackReference: isInverse }),
        })

        // Ensure target node exists (might be external/not in schema)
        if (!nodes[target]) {
          nodes[target] = {
            name: target,
            dependsOn: [],
            dependedOnBy: [],
            softDependsOn: [],
          }
        }

        // Determine dependency type based on operator
        // sourceNode is guaranteed to exist from the first loop
        // targetNode is guaranteed to exist from the check above
        const sourceNode = nodes[typeName]
        const targetNode = nodes[target]
        if (!sourceNode || !targetNode || isInverse) continue

        if (isSoft || isOptionalField || (!isBackward && isArray) || isUnion) {
          // Soft dependency (fuzzy search), optional field, list (can be empty), or one of several types
          if (!sourceNode.softDependsOn.includes(target)) {
            sourceNode.softDependsOn.push(target)
          }
        } else if (!isBackward) {
          // Hard dependency for forward exact references (->)
          // Backward references (<-) don't create generation dependencies
          // because the parent creates the child, not vice versa
          if (!sourceNode.dependsOn.includes(target)) {
            sourceNode.dependsOn.push(target)
          }
          if (!targetNode.dependedOnBy.includes(typeName)) {
            targetNode.dependedOnBy.push(typeName)
          }
        }
      }
    }
  }

  return { nodes, edges }
}

// =============================================================================
// Order
// =============================================================================

/** Whether the edge is from a `->` list or union, whose type comes first only where possible */
function isFirstIfPossible(edge: DependencyEdge): boolean {
  if (edge.isBackReference || edge.operator !== '->' || edge.fieldName.endsWith('?')) return false
  return edge.isArray || !!edge.isUnion
}

/** The types of the `->` lists and unions of each type */
function listAndUnionDependencies(graph: DependencyGraph): Map<string, Set<string>> {
  const types = new Map<string, Set<string>>()
  for (const edge of graph.edges) {
    if (!isFirstIfPossible(edge)) continue
    types.set(edge.from, (types.get(edge.from) ?? new Set()).add(edge.to))
  }
  return types
}

/** Something that a record of `type` needs: a record of one of the types */
interface Requirement {
  type: string
  oneOf: string[]
}

interface Needs {
  /** For each type, the types that come before it where possible, in the order of the fields */
  first: Map<string, string[]>
  required: Requirement[]
}

function needsOf(graph: DependencyGraph, ignoreOptional = false): Needs {
  const first = new Map<string, Set<string>>()
  const hard = new Map<string, Set<string>>()
  for (const [type, node] of Object.entries(graph.nodes)) {
    first.set(type, new Set())
    hard.set(type, new Set(node.dependsOn))
  }
  if (ignoreOptional) {
    // One required field is enough to need a type
    const needed = new Set<string>()
    const isRequired = (edge: DependencyEdge) => !edge.fieldName.endsWith('?')
    for (const edge of graph.edges) if (isRequired(edge)) needed.add(`${edge.from} ${edge.to}`)
    for (const { from, to } of graph.edges) {
      if (!needed.has(`${from} ${to}`)) hard.get(from)?.delete(to)
    }
  }

  const unions = new Map<string, Requirement>()
  for (const edge of graph.edges) {
    const { from, to, fieldName } = edge
    const isListOrUnion = isFirstIfPossible(edge)
    const isRequired = edge.operator === '->' && !fieldName.endsWith('?')
    if (isListOrUnion || (isRequired && hard.get(from)?.has(to))) first.get(from)?.add(to)
    if (!isListOrUnion || edge.isArray) continue
    const key = `${from} ${fieldName}`
    if (!unions.has(key)) unions.set(key, { type: from, oneOf: [] })
    unions.get(key)!.oneOf.push(to)
  }
  const required = [...unions.values()]
  for (const [type, types] of hard) {
    for (const to of types) {
      first.get(type)!.add(to)
      required.push({ type, oneOf: [to] })
    }
  }
  return { first: new Map([...first].map(([type, types]) => [type, [...types]])), required }
}

/**
 * Prepare a function that finds the types that can be created: those whose required types can, and
 * for a union at least one of them. A list or an optional field does not matter.
 */
function creatableTypes({ first, required }: Needs): (without: Set<string>) => Set<string> {
  const types = new Set([...first.keys(), ...[...first.values()].flat()])
  const counts = new Map<string, number>()
  const usedBy = new Map<string, Requirement[]>()
  for (const requirement of required) {
    counts.set(requirement.type, (counts.get(requirement.type) ?? 0) + 1)
    for (const type of requirement.oneOf) {
      if (!usedBy.has(type)) usedBy.set(type, [])
      usedBy.get(type)!.push(requirement)
    }
  }

  return (without) => {
    const open = new Map(counts)
    const met = new Set<Requirement>()
    const found = [...types].filter((type) => !counts.has(type) && !without.has(type))
    for (const type of found) {
      for (const requirement of usedBy.get(type) ?? []) {
        if (met.has(requirement)) continue
        met.add(requirement)
        const left = open.get(requirement.type)! - 1
        open.set(requirement.type, left)
        if (left === 0 && !without.has(requirement.type)) found.push(requirement.type)
      }
    }
    return new Set(found)
  }
}

/** For each type that cannot be created, the types that it waits for */
function blockersOf({ required }: Needs, creatable: Set<string>): Map<string, string[]> {
  const blockers = new Map<string, Set<string>>()
  for (const { type, oneOf } of required) {
    if (oneOf.some((other) => creatable.has(other))) continue
    if (!blockers.has(type)) blockers.set(type, new Set())
    for (const other of oneOf) blockers.get(type)!.add(other)
  }
  return new Map([...blockers].map(([type, types]) => [type, [...types]]))
}

/** The cycles of types that wait for each other, from the given types on */
function cyclesOf(blockers: Map<string, string[]>, starts: Iterable<string>): string[][] {
  const cycles: string[][] = []
  const visited = new Set<string>()
  const visiting = new Set<string>()

  function visit(type: string, path: string[]): void {
    if (visiting.has(type)) {
      cycles.push([...path.slice(path.indexOf(type)), type])
      return
    }
    if (visited.has(type)) return
    visited.add(type)
    visiting.add(type)
    for (const other of blockers.get(type) ?? []) visit(other, [...path, type])
    visiting.delete(type)
  }

  for (const type of starts) visit(type, [])
  return cycles
}

/** All that can be reached from a type, itself first */
function reachable(root: string, next: (type: string) => string[]): Set<string> {
  const found = new Set([root])
  for (const type of found) for (const other of next(type)) found.add(other)
  return found
}

interface Order {
  /** The types in an order in which they can be created. Without the root if it cannot be. */
  types: string[]
  /** What each type comes after. For a type that cannot be created, also what it waits for. */
  after: Map<string, string[]>
  /** The cycle that the root waits for, if it cannot be created */
  cycle?: string[] | undefined
}

function orderOf(graph: DependencyGraph, root: string, ignoreOptional = false): Order {
  const needs = needsOf(graph, ignoreOptional)
  const creatableWithout = creatableTypes(needs)
  const creatable = creatableWithout(new Set())
  const firstOf = (type: string) => needs.first.get(type) ?? []
  const blockers = blockersOf(needs, creatable)
  const cycle = cyclesOf(blockers, [root])[0]
  const after = new Map<string, string[]>()
  for (const [type, types] of blockers) {
    const before = firstOf(type).filter((other) => creatable.has(other) || types.includes(other))
    after.set(type, before)
  }
  // Without a cycle of any kind behind them. The others have to be looked at one by one.
  const all = [...needs.first].flatMap(([type, types]) =>
    types.map((to) => ({ type, oneOf: [to] }))
  )
  const free = creatableTypes({ first: needs.first, required: all })(new Set())

  const done = new Set<string>()
  const visiting = new Set<string>()
  function visit(type: string): void {
    if (done.has(type)) return
    visiting.add(type)
    // A type that needs one of those that wait for it cannot come before it
    const before = firstOf(type)
    const isFree = before.every((other) => done.has(other) || free.has(other))
    const possible = isFree ? undefined : creatableWithout(visiting)
    const types = before.filter((other) => !possible || possible.has(other))
    types.forEach(visit)
    if (type === root && possible) {
      // What was left out before another type, but can come before the root
      for (const other of reachable(root, (from) =>
        firstOf(from).filter((to) => possible.has(to))
      )) {
        if (other === root || done.has(other)) continue
        visit(other)
        types.push(other)
      }
    }
    after.set(type, types)
    visiting.delete(type)
    done.add(type)
  }

  if (!cycle) visit(root)
  else {
    for (const type of reachable(root, (from) => after.get(from) ?? [])) {
      if (creatable.has(type)) visit(type)
    }
  }
  return { types: [...done], after, cycle }
}

// =============================================================================
// Topological Sort
// =============================================================================

/**
 * Compute topological order for generating types
 *
 * Returns types in order such that dependencies come before dependents.
 * This is essential for cascade generation - we need to create referenced
 * entities before the entities that reference them.
 *
 * The types of a list or union come first too. One that needs the record itself, or that cannot be
 * created at all, is left out of the result. `getAllDependencies()` has it.
 *
 * @param graph - The dependency graph
 * @param rootType - The root type to start from
 * @param ignoreOptional - If true, optional dependencies don't contribute to ordering
 * @returns Array of type names in generation order (dependencies first, root last)
 * @throws CircularDependencyError if no record of the root type can be created, because required
 *         types need each other. For a union, that is so if each of its types does.
 */
export function topologicalSort(
  graph: DependencyGraph,
  rootType: string,
  ignoreOptional = false
): string[] {
  const { types, cycle } = orderOf(graph, rootType, ignoreOptional)
  if (cycle) throw new CircularDependencyError(cycle)
  return types
}

// =============================================================================
// Cycle Detection
// =============================================================================

/**
 * Options for cycle detection
 */
export interface DetectCyclesOptions {
  /** If true, optional dependencies are ignored when detecting cycles */
  ignoreOptional?: boolean
}

/**
 * Detect all cycles in the dependency graph
 *
 * These are required types that need each other, so that no record of them can be created. A list makes
 * no cycle, because it can be empty. A union makes one only if no record of any of its types can be
 * created.
 *
 * @param graph - The dependency graph to check
 * @param options - Detection options
 * @returns Array of cycles, where each cycle is an array of type names
 *          The first and last element of each cycle are the same (showing the loop)
 */
export function detectCycles(
  graph: DependencyGraph,
  options: DetectCyclesOptions = {}
): string[][] {
  const needs = needsOf(graph, options.ignoreOptional)
  const blockers = blockersOf(needs, creatableTypes(needs)(new Set()))
  return cyclesOf(blockers, Object.keys(graph.nodes))
}

// =============================================================================
// Parallel Groups
// =============================================================================

/**
 * Get parallel generation groups - types that can be generated concurrently
 *
 * Returns an array of arrays, where each inner array contains types that
 * can be generated in parallel (they have no dependencies on each other).
 * Groups are ordered so that earlier groups must complete before later ones.
 *
 * @param graph - The dependency graph
 * @param rootType - The root type to start from
 * @returns Array of parallel groups, in execution order
 */
export function getParallelGroups(graph: DependencyGraph, rootType: string): string[][] {
  const inDegree: Record<string, number> = {}
  const relevantNodes = new Set<string>()
  const { after } = orderOf(graph, rootType)
  const dependenciesOf = (type: string) => after.get(type) ?? []
  const dependents = new Map<string, string[]>()

  // First, find all nodes reachable from root
  function findReachable(node: string): void {
    if (relevantNodes.has(node)) return
    relevantNodes.add(node)
    for (const dep of dependenciesOf(node)) {
      findReachable(dep)
    }
  }
  findReachable(rootType)

  // Initialize in-degrees for relevant nodes only
  for (const node of relevantNodes) {
    inDegree[node] = 0
  }

  // Count incoming edges (dependencies)
  for (const node of relevantNodes) {
    for (const dep of dependenciesOf(node)) {
      inDegree[node] = (inDegree[node] ?? 0) + 1
      if (!dependents.has(dep)) dependents.set(dep, [])
      dependents.get(dep)!.push(node)
    }
  }

  const groups: string[][] = []

  while (Object.keys(inDegree).length > 0) {
    // Find all nodes with in-degree 0 (no remaining dependencies)
    const group = Object.entries(inDegree)
      .filter(([, degree]) => degree === 0)
      .map(([node]) => node)

    if (group.length === 0) {
      // Remaining nodes have cycles - break to avoid infinite loop
      break
    }

    groups.push(group)

    // Remove processed nodes and update in-degrees
    for (const node of group) {
      delete inDegree[node]
      // Reduce in-degree of nodes that depend on this node
      for (const dependent of dependents.get(node) ?? []) {
        if (dependent in inDegree) {
          const currentDegree = inDegree[dependent] ?? 0
          inDegree[dependent] = currentDegree - 1
        }
      }
    }
  }

  return groups
}

// =============================================================================
// Utility Functions
// =============================================================================

/**
 * Get all dependencies for a specific type (including transitive), with the types of lists and every
 * type of a union
 *
 * @param graph - The dependency graph
 * @param typeName - The type to get dependencies for
 * @returns Set of all type names this type depends on
 */
export function getAllDependencies(graph: DependencyGraph, typeName: string): Set<string> {
  const deps = new Set<string>()
  const listsAndUnions = listAndUnionDependencies(graph)

  function collect(node: string): void {
    const nodeInfo = graph.nodes[node]
    if (!nodeInfo) return

    for (const dep of [...nodeInfo.dependsOn, ...(listsAndUnions.get(node) ?? [])]) {
      if (!deps.has(dep)) {
        deps.add(dep)
        collect(dep)
      }
    }
  }

  collect(typeName)
  return deps
}

/**
 * Check if the graph has any cycles
 *
 * @param graph - The dependency graph
 * @returns true if cycles exist, false otherwise
 */
export function hasCycles(graph: DependencyGraph): boolean {
  return detectCycles(graph).length > 0
}

/**
 * Get a human-readable visualization of the dependency graph
 *
 * @param graph - The dependency graph
 * @returns Multi-line string showing the graph structure
 */
export function visualizeGraph(graph: DependencyGraph): string {
  const lines: string[] = ['Dependency Graph:', '']

  for (const [name, node] of Object.entries(graph.nodes)) {
    lines.push(`${name}:`)
    if (node.dependsOn.length > 0) {
      lines.push(`  -> ${node.dependsOn.join(', ')} (hard deps)`)
    }
    if (node.softDependsOn.length > 0) {
      lines.push(`  ~> ${node.softDependsOn.join(', ')} (soft deps)`)
    }
    if (node.dependedOnBy.length > 0) {
      lines.push(`  <- ${node.dependedOnBy.join(', ')} (depended on by)`)
    }
    if (node.dependsOn.length === 0 && node.softDependsOn.length === 0) {
      lines.push(`  (no dependencies)`)
    }
    lines.push('')
  }

  return lines.join('\n')
}
