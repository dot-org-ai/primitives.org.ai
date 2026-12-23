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

/** Whether each field between two types is optional. One required field is enough to need the type. */
function isOnlyOptional(graph: DependencyGraph, from: string, to: string): boolean {
  const edges = graph.edges.filter((edge) => edge.from === from && edge.to === to)
  return edges.length > 0 && edges.every((edge) => edge.fieldName.endsWith('?'))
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

/**
 * The types that come before each type: its hard dependencies, and the types of its lists and
 * unions. A type of a list or union is left out where it would make a cycle, or where its own
 * dependencies have one.
 */
function orderedDependencies(graph: DependencyGraph): (type: string) => string[] {
  const hard = (type: string) => graph.nodes[type]?.dependsOn ?? []
  const listsAndUnions = listAndUnionDependencies(graph)
  if (listsAndUnions.size === 0) return hard

  // In the order of the fields
  const all = new Map(Object.keys(graph.nodes).map((type) => [type, new Set<string>()]))
  for (const { from, to } of graph.edges) {
    if (listsAndUnions.get(from)?.has(to) || hard(from).includes(to)) all.get(from)?.add(to)
  }
  for (const [type, types] of all) for (const to of hard(type)) types.add(to)

  const cycleOf = cycles(all)
  const isInCycle = hasHardCycle(graph)
  return (type) =>
    [...(all.get(type) ?? [])].filter(
      (to) =>
        hard(type).includes(to) || (cycleOf.get(type) !== cycleOf.get(to) && !isInCycle.has(to))
    )
}

/** The types whose hard dependencies are in a cycle, or lead to one */
function hasHardCycle(graph: DependencyGraph): Set<string> {
  const waiting = new Map(
    Object.values(graph.nodes).map((node) => [node.name, node.dependsOn.length] as const)
  )
  const ready = [...waiting].filter(([, count]) => count === 0).map(([type]) => type)
  for (const type of ready) {
    waiting.delete(type)
    for (const dependent of graph.nodes[type]!.dependedOnBy) {
      const count = waiting.get(dependent)! - 1
      waiting.set(dependent, count)
      if (count === 0) ready.push(dependent)
    }
  }
  return new Set(waiting.keys())
}

/** A number for each type. Two types have the same one if each of them leads to the other. */
function cycles(dependencies: Map<string, Set<string>>): Map<string, number> {
  // Tarjan's algorithm, with its own stack because a chain of types can be long
  const found = new Map<string, number>()
  const lowest = new Map<string, number>()
  const result = new Map<string, number>()
  const open: string[] = []
  const enter = (type: string) => {
    found.set(type, found.size)
    lowest.set(type, found.get(type)!)
    open.push(type)
    return { type, rest: [...(dependencies.get(type) ?? [])].values() }
  }
  const lower = (type: string, to: number) => lowest.set(type, Math.min(lowest.get(type)!, to))

  for (const start of dependencies.keys()) {
    if (found.has(start)) continue
    const path = [enter(start)]
    while (path.length > 0) {
      const { type, rest } = path.at(-1)!
      const next = rest.next()
      if (!next.done) {
        if (!found.has(next.value)) path.push(enter(next.value))
        else if (!result.has(next.value)) lower(type, found.get(next.value)!)
        continue
      }
      path.pop()
      const parent = path.at(-1)
      if (parent) lower(parent.type, lowest.get(type)!)
      if (lowest.get(type) !== found.get(type)) continue
      for (let member: string | undefined; member !== type; ) {
        member = open.pop()!
        result.set(member, found.get(type)!)
      }
    }
  }
  return result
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
 * The types of a list or union come first too, except where that would make a cycle.
 *
 * @param graph - The dependency graph
 * @param rootType - The root type to start from
 * @param ignoreOptional - If true, optional dependencies don't contribute to ordering
 * @returns Array of type names in generation order (dependencies first, root last)
 * @throws CircularDependencyError if a cycle is detected
 */
export function topologicalSort(
  graph: DependencyGraph,
  rootType: string,
  ignoreOptional = false
): string[] {
  const visited = new Set<string>()
  const visiting = new Set<string>()
  const result: string[] = []
  const dependenciesOf = orderedDependencies(graph)

  function visit(typeName: string, path: string[]): void {
    if (visited.has(typeName)) return

    if (visiting.has(typeName)) {
      // Circular dependency detected
      const cycleStart = path.indexOf(typeName)
      const cyclePath = [...path.slice(cycleStart), typeName]
      throw new CircularDependencyError(cyclePath)
    }

    visiting.add(typeName)

    if (graph.nodes[typeName]) {
      for (const dep of dependenciesOf(typeName)) {
        if (ignoreOptional && graph.nodes[dep] && isOnlyOptional(graph, typeName, dep)) continue
        visit(dep, [...path, typeName])
      }
    }

    visiting.delete(typeName)
    visited.add(typeName)
    result.push(typeName)
  }

  visit(rootType, [])

  return result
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
 * A list or a union of several types alone makes no cycle: a list can be empty, and a record needs
 * only one type of a union.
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
  const cycles: string[][] = []
  const visited = new Set<string>()
  const recStack = new Set<string>()

  function dfs(node: string, path: string[]): void {
    if (recStack.has(node)) {
      // Found a cycle
      const cycleStart = path.indexOf(node)
      const cycle = [...path.slice(cycleStart), node]
      cycles.push(cycle)
      return
    }

    if (visited.has(node)) return

    visited.add(node)
    recStack.add(node)

    const nodeInfo = graph.nodes[node]
    if (nodeInfo) {
      for (const dep of nodeInfo.dependsOn) {
        if (options.ignoreOptional && isOnlyOptional(graph, node, dep)) continue
        dfs(dep, [...path, node])
      }
    }

    recStack.delete(node)
  }

  for (const node of Object.keys(graph.nodes)) {
    dfs(node, [])
  }

  return cycles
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
  const dependenciesOf = orderedDependencies(graph)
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
 * Get all dependencies for a specific type (including transitive), with those of lists and every type of a union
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
