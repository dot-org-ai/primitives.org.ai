/**
 * Markdown Task List Parser and Serializer
 *
 * Bidirectional conversion between markdown task lists and Task objects.
 *
 * ## Syntax
 *
 * - `- [ ]` = Unordered/parallel tasks (can run simultaneously)
 * - `1. [ ]` = Ordered/sequential tasks (must run in order)
 * - `- [x]` or `1. [x]` = Completed task
 * - `- [-]` = In progress task
 * - `- [~]` = Blocked task
 * - `- [!]` = Failed task
 * - Indentation (2 spaces) = Subtasks
 * - `# Heading` = Project name
 * - `## Heading` = Task group/section
 *
 * ## Example
 *
 * ```markdown
 * # Launch Feature
 *
 * ## Planning (parallel)
 * - [ ] Design mockups
 * - [ ] Write technical spec
 * - [x] Create project board
 *
 * ## Implementation (sequential)
 * 1. [ ] Implement backend API
 * 2. [-] Implement frontend UI
 *    - [ ] Create components
 *    - [ ] Add state management
 * 3. [ ] Write tests
 *
 * ## Deployment
 * 1. [ ] Deploy to staging
 * 2. [ ] QA testing
 * 3. [ ] Deploy to production
 * ```
 *
 * @packageDocumentation
 */

import type { TaskStatus, TaskPriority } from './types.js'
import type {
  Project,
  TaskNode,
  TaskDefinition,
  ParallelGroup,
  SequentialGroup,
} from './project.js'
import { task, parallel, sequential, createProject } from './project.js'

const statusByMarker = new Map<string, TaskStatus>([
  [' ', 'pending'],
  ['x', 'completed'],
  ['-', 'in_progress'],
  ['~', 'blocked'],
  ['!', 'failed'],
  ['/', 'cancelled'],
  ['?', 'review'],
])
const markerByStatus = new Map<unknown, string>(
  Array.from(statusByMarker, ([marker, status]) => [status, marker])
)
markerByStatus.set('assigned', '-')

const priorities: [string, TaskPriority][] = [
  ['!!', 'critical'],
  ['!', 'urgent'],
  ['^', 'high'],
  ['v', 'low'],
]

function parseTitle(title: string): { title: string; priority: TaskPriority } {
  for (const [marker, priority] of priorities) {
    if (!title.startsWith(marker)) continue
    // Keep compact "vLow" and spaced "v verify", without stripping the v in "verify".
    if (marker === 'v' && !/^v[\sA-Z]/.test(title)) continue
    return { title: title.slice(marker.length).trim(), priority }
  }
  return { title, priority: 'normal' }
}

/**
 * Parse a markdown string into a Project
 *
 * @example
 * ```ts
 * const markdown = `
 * # My Project
 *
 * - [ ] Task 1
 * - [ ] Task 2
 *
 * ## Sequential Work
 * 1. [ ] Step 1
 * 2. [ ] Step 2
 * `
 *
 * const project = parseMarkdown(markdown)
 * ```
 */
export function parseMarkdown(markdown: string): Project {
  let name: string | undefined
  const groups: TaskNode[] = []
  const parents: TaskDefinition[] = []
  let section: string | undefined
  let group: ParallelGroup | SequentialGroup | undefined

  for (const [index, line] of markdown.split(/\r\n?|\n/).entries()) {
    const heading = /^\s*(#{1,2})\s+(?:(?!\s)|(?=.$))(.+)$/.exec(line)
    if (heading) {
      if (heading[1] === '#') {
        name ??= heading[2]!.trim()
      } else {
        section = heading[2]!.trim()
        group = undefined
        parents.length = 0
      }
      continue
    }

    const checkbox = /^(\s*)([-*]|\d+\.)\s+\[([^\]]*)\]\s*(?!\s)(.*)$/.exec(line)
    if (!checkbox) continue
    const depth = Math.floor(checkbox[1]!.length / 2)
    if (depth > parents.length) continue
    const status = statusByMarker.get(checkbox[3]!.toLowerCase()) ?? 'pending'
    const { title, priority } = parseTitle(checkbox[4]!.trim())
    const item = task(title, {
      priority,
      metadata: { _originalStatus: status, _lineNumber: index },
    })

    // Only the first top-level list marker can infer a section's mode.
    if (!group) {
      const sectionMode = /\((parallel|sequential)\)$/i.exec(section ?? '')?.[1]?.toLowerCase()
      const mode = sectionMode ?? (checkbox[2]!.endsWith('.') ? 'sequential' : 'parallel')
      group = mode === 'sequential' ? sequential() : parallel()
      if (section) group.section = section
      groups.push(group)
    }
    parents.length = depth
    const parent = parents.at(-1)
    if (parent) {
      parent.subtasks ??= []
      parent.subtasks.push(item)
    } else {
      group.tasks.push(item)
    }
    parents.push(item)
  }

  return createProject({ name: name ?? 'Untitled Project', tasks: groups })
}

// ============================================================================
// Serializer
// ============================================================================

/**
 * Options for markdown serialization
 */
export interface SerializeOptions {
  /** Include status markers (default: true) */
  includeStatus?: boolean
  /** Include priority markers (default: false) */
  includePriority?: boolean
  /** Indent size in spaces (default: 2) */
  indentSize?: number
  /** Include section headings (default: true) */
  includeSections?: boolean
}

function formatTitle(node: TaskDefinition, options: SerializeOptions): string {
  if (!options.includePriority || !node.priority) return node.title
  const marker = priorities.find(([, priority]) => priority === node.priority)?.[0] ?? ''
  if (marker === 'v' && !/^[A-Z]/.test(node.title)) return 'v ' + node.title
  return marker + node.title
}

/**
 * Serialize a Project to markdown
 *
 * @example
 * ```ts
 * const project = createProject({
 *   name: 'My Project',
 *   tasks: [
 *     parallel(
 *       task('Task 1'),
 *       task('Task 2'),
 *     ),
 *     sequential(
 *       task('Step 1'),
 *       task('Step 2'),
 *     ),
 *   ],
 * })
 *
 * const markdown = toMarkdown(project)
 * // # My Project
 * //
 * // - [ ] Task 1
 * // - [ ] Task 2
 * //
 * // 1. [ ] Step 1
 * // 2. [ ] Step 2
 * ```
 */
export function toMarkdown(project: Project, options: SerializeOptions = {}): string {
  const lines = [`# ${project.name}`, '']
  if (project.description) lines.push(project.description, '')

  function append(node: TaskNode, indent: string, number?: number): void {
    if (node.__type !== 'task') {
      let next = 1
      for (const child of node.tasks) {
        const numbered = node.__type === 'sequential' && child.__type === 'task'
        append(child, indent, numbered ? next++ : undefined)
      }
      return
    }

    const prefix = number === undefined ? '-' : `${number}.`
    const status = options.includeStatus === false ? undefined : node.metadata?.['_originalStatus']
    const marker = markerByStatus.get(status) ?? ' '
    lines.push(`${indent}${prefix} [${marker}] ${formatTitle(node, options)}`)
    for (const child of node.subtasks ?? []) {
      append(child, indent + ' '.repeat(options.indentSize || 2))
    }
  }

  for (const node of project.tasks) {
    if (options.includeSections !== false && node.__type !== 'task' && node.section) {
      lines.push(`## ${node.section}`, '')
    }
    append(node, '')
    lines.push('')
  }
  return lines.join('\n').trim() + '\n'
}

// ============================================================================
// Conversion Utilities
// ============================================================================

/**
 * Update task statuses in a project from markdown
 * (Useful for syncing when markdown is edited externally)
 */
export function syncStatusFromMarkdown(project: Project, markdown: string): Project {
  const statusMap = new Map<string, TaskStatus>()

  function collectStatuses(node: TaskNode): void {
    if (node.__type !== 'task') {
      node.tasks.forEach(collectStatuses)
      return
    }
    statusMap.set(node.title, node.metadata?.['_originalStatus'] as TaskStatus)
    node.subtasks?.forEach(collectStatuses)
  }
  parseMarkdown(markdown).tasks.forEach(collectStatuses)

  function updateStatuses(node: TaskNode): TaskNode {
    if (node.__type !== 'task') return { ...node, tasks: node.tasks.map(updateStatuses) }
    const status = statusMap.get(node.title)
    return {
      ...node,
      ...(status && { metadata: { ...node.metadata, _originalStatus: status } }),
      ...(node.subtasks && { subtasks: node.subtasks.map(updateStatuses) }),
    }
  }

  return {
    ...project,
    tasks: project.tasks.map(updateStatuses),
    updatedAt: new Date(),
  }
}
