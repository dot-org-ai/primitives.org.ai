/**
 * Fallback Resolution Patterns for Human Decisions
 *
 * This module provides primitives for:
 * - Decision logging with full context and audit trail
 * - Feedback loops for AI model improvement
 * - Fallback chains for human escalation
 * - Decision analytics and pattern detection
 */

import { printableCause } from './printable-cause.js'
import { checkDelay, withinTime } from 'digital-workers/delay'
import type { HumanStore } from './types.js'

/**
 * Context for a decision
 */
export interface DecisionContext {
  /** The original request ID */
  requestId: string
  /** Type of request (approval, review, decision, etc.) */
  requestType: string
  /** AI's suggested decision (if any) */
  aiSuggestion?: string
  /** AI's confidence in its suggestion (0-1) */
  aiConfidence?: number
  /** Original input data for the decision */
  inputData: unknown
  /** Timestamp of the original request */
  timestamp: Date
}

/**
 * A logged decision with full context
 */
export interface DecisionLog {
  /** Unique decision ID */
  id: string
  /** Who made the decision */
  decisionMaker: string
  /** The decision made */
  decision: string
  /** Context of the decision */
  context: DecisionContext
  /** Human reasoning for the decision */
  reasoning?: string
  /** Additional metadata */
  metadata?: Record<string, unknown>
  /** When the decision was made */
  timestamp: Date
  /** Version number for tracking updates */
  version: number
  /** Previous versions of this decision */
  previousVersions?: Array<{ decision: string; reasoning?: string; timestamp: Date }>
  /** Whether this decision overrides AI suggestion */
  isOverride: boolean
  /** Override details if applicable */
  overrideDetails?: {
    aiRecommendation: string
    humanDecision: string
    aiConfidence: number
  }
}

/**
 * Input for logging a decision
 */
export interface LogDecisionInput {
  decisionMaker: string
  decision: string
  context: DecisionContext
  reasoning?: string
  metadata?: Record<string, unknown>
}

/**
 * Compliance report filters
 */
export interface ComplianceReportFilters {
  decisionMaker?: string
  startDate?: Date
  endDate?: Date
}

/**
 * Compliance report
 */
export interface ComplianceReport {
  totalDecisions: number
  overrides: number
  overrideRate: number
  /** The decisions against the AI. `getAllDecisions()` gives the others too. */
  overrideDecisions: DecisionLog[]
}

/**
 * Decision Logger for audit trail
 */
export class DecisionLogger {
  private decisions = new Map<string, DecisionLog>()
  private decisionsByRequest = new Map<string, string[]>()
  private idCounter = 0

  /**
   * Generate a unique decision ID
   */
  private generateId(): string {
    return `dec_${Date.now()}_${++this.idCounter}`
  }

  /**
   * Check if decision is an override of AI suggestion
   */
  private isOverrideDecision(decision: string, context: DecisionContext): boolean {
    if (!context.aiSuggestion) return false

    // Normalize decisions for comparison
    const normalizedDecision = this.normalizeDecision(decision)
    const normalizedAiSuggestion = this.normalizeDecision(context.aiSuggestion)

    return normalizedDecision !== normalizedAiSuggestion
  }

  /**
   * Normalize decision string for comparison
   */
  private normalizeDecision(decision: string): string {
    const normalized = decision.toLowerCase().trim()
    // Map common synonyms
    if (normalized === 'approved' || normalized === 'approve') return 'approve'
    if (normalized === 'rejected' || normalized === 'reject') return 'reject'
    return normalized
  }

  /**
   * Log a human decision with full context
   */
  logDecision(input: LogDecisionInput): DecisionLog {
    const id = this.generateId()
    const isOverride = this.isOverrideDecision(input.decision, input.context)

    const log: DecisionLog = {
      id,
      decisionMaker: input.decisionMaker,
      decision: input.decision,
      context: input.context,
      ...(input.reasoning !== undefined && { reasoning: input.reasoning }),
      ...(input.metadata !== undefined && { metadata: input.metadata }),
      timestamp: new Date(),
      version: 1,
      isOverride,
      ...(isOverride &&
        input.context.aiSuggestion &&
        input.context.aiConfidence && {
          overrideDetails: {
            aiRecommendation: input.context.aiSuggestion,
            humanDecision: input.decision,
            aiConfidence: input.context.aiConfidence,
          },
        }),
    }

    this.decisions.set(id, log)

    // Index by request ID
    const requestLogs = this.decisionsByRequest.get(input.context.requestId) || []
    requestLogs.push(id)
    this.decisionsByRequest.set(input.context.requestId, requestLogs)

    return log
  }

  /**
   * Update an existing decision (creates new version)
   */
  updateDecision(id: string, updates: { decision: string; reasoning?: string }): DecisionLog {
    const existing = this.decisions.get(id)
    if (!existing) {
      throw new Error(`Decision not found: ${id}`)
    }

    const previousVersion = {
      decision: existing.decision,
      ...(existing.reasoning !== undefined && { reasoning: existing.reasoning }),
      timestamp: existing.timestamp,
    }

    const reasoningValue = updates.reasoning ?? existing.reasoning
    const updated: DecisionLog = {
      ...existing,
      decision: updates.decision,
      ...(reasoningValue !== undefined && { reasoning: reasoningValue }),
      timestamp: new Date(),
      version: existing.version + 1,
      previousVersions: [...(existing.previousVersions || []), previousVersion],
      isOverride: this.isOverrideDecision(updates.decision, existing.context),
    }

    this.decisions.set(id, updated)
    return updated
  }

  /**
   * Get decision history for a request
   */
  getDecisionHistory(requestId: string): DecisionLog[] {
    const logIds = this.decisionsByRequest.get(requestId) || []
    return logIds
      .map((id) => this.decisions.get(id))
      .filter((log): log is DecisionLog => log !== undefined)
      .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime())
  }

  /**
   * Query decisions by date range
   */
  queryByDateRange(startDate: Date, endDate: Date): DecisionLog[] {
    return Array.from(this.decisions.values()).filter(
      (log) => log.context.timestamp >= startDate && log.context.timestamp <= endDate
    )
  }

  /**
   * Get compliance report
   */
  getComplianceReport(filters: ComplianceReportFilters = {}): ComplianceReport {
    let decisions = Array.from(this.decisions.values())

    if (filters.decisionMaker) {
      decisions = decisions.filter((d) => d.decisionMaker === filters.decisionMaker)
    }

    if (filters.startDate) {
      decisions = decisions.filter((d) => d.context.timestamp >= filters.startDate!)
    }

    if (filters.endDate) {
      decisions = decisions.filter((d) => d.context.timestamp <= filters.endDate!)
    }

    const overrideDecisions = decisions.filter((d) => d.isOverride)

    return {
      totalDecisions: decisions.length,
      overrides: overrideDecisions.length,
      overrideRate: decisions.length > 0 ? overrideDecisions.length / decisions.length : 0,
      overrideDecisions,
    }
  }

  /**
   * Get all decisions (for analytics)
   */
  getAllDecisions(): DecisionLog[] {
    return Array.from(this.decisions.values())
  }

  /**
   * Get decision by ID
   */
  getDecision(id: string): DecisionLog | undefined {
    return this.decisions.get(id)
  }

  /**
   * Clear all decisions (for testing)
   */
  clear(): void {
    this.decisions.clear()
    this.decisionsByRequest.clear()
    this.idCounter = 0
  }
}

/**
 * Feedback signal for AI model improvement
 */
export interface FeedbackSignal {
  /** Unique signal ID */
  id: string
  /** Type of signal */
  type: 'reinforcement' | 'correction'
  /** The correct label from human decision */
  label: string
  /** Weight of this signal for training */
  weight: number
  /** Training data */
  trainingData: {
    input: unknown
    output?: unknown
    correction?: string
  }
  /** When the signal was generated */
  timestamp: Date
}

/**
 * Input for generating a feedback signal
 */
export interface GenerateSignalInput {
  decisionId: string
  requestId: string
  inputData: unknown
  aiPrediction: string
  aiConfidence?: number
  humanDecision: string
  outcome: 'correct' | 'override' | 'unknown'
  reasoning?: string
}

/**
 * Training batch
 */
export interface TrainingBatch {
  signals: FeedbackSignal[]
  stats: {
    totalSignals: number
    corrections: number
    reinforcements: number
  }
}

/**
 * Accuracy metrics
 */
export interface AccuracyMetrics {
  overallAccuracy: number
  totalDecisions: number
  correctPredictions: number
}

/**
 * Feedback Loop for AI model improvement
 */
export class FeedbackLoop {
  private signals: FeedbackSignal[] = []
  private idCounter = 0

  /**
   * Generate a unique signal ID
   */
  private generateId(): string {
    return `sig_${Date.now()}_${++this.idCounter}`
  }

  /**
   * Generate a training signal from a human decision
   */
  generateSignal(input: GenerateSignalInput): FeedbackSignal {
    const isCorrection = input.outcome === 'override'

    const signal: FeedbackSignal = {
      id: this.generateId(),
      type: isCorrection ? 'correction' : 'reinforcement',
      label: input.humanDecision,
      weight: isCorrection ? 2.0 : 1.0, // Corrections have higher weight
      trainingData: {
        input: input.inputData,
        ...(input.reasoning !== undefined && { correction: input.reasoning }),
      },
      timestamp: new Date(),
    }

    this.signals.push(signal)
    return signal
  }

  /**
   * Get training batch
   */
  getTrainingBatch(options: { minSize?: number } = {}): TrainingBatch {
    const minSize = options.minSize || 1

    if (this.signals.length < minSize) {
      return {
        signals: [],
        stats: { totalSignals: 0, corrections: 0, reinforcements: 0 },
      }
    }

    const corrections = this.signals.filter((s) => s.type === 'correction')
    const reinforcements = this.signals.filter((s) => s.type === 'reinforcement')

    return {
      signals: [...this.signals],
      stats: {
        totalSignals: this.signals.length,
        corrections: corrections.length,
        reinforcements: reinforcements.length,
      },
    }
  }

  /**
   * Export signals in standard ML format
   */
  exportForTraining(format: 'jsonl' | 'json' = 'jsonl'): string {
    if (format === 'jsonl') {
      return this.signals
        .map((s) =>
          JSON.stringify({
            input: s.trainingData.input,
            label: s.label,
            weight: s.weight,
          })
        )
        .join('\n')
    }

    return JSON.stringify(
      this.signals.map((s) => ({
        input: s.trainingData.input,
        label: s.label,
        weight: s.weight,
      }))
    )
  }

  /**
   * Get accuracy metrics
   */
  getAccuracyMetrics(): AccuracyMetrics {
    const total = this.signals.length
    const correct = this.signals.filter((s) => s.type === 'reinforcement').length

    return {
      overallAccuracy: total > 0 ? correct / total : 0,
      totalDecisions: total,
      correctPredictions: correct,
    }
  }

  /**
   * Clear all signals (for testing)
   */
  clear(): void {
    this.signals = []
    this.idCounter = 0
  }
}

/**
 * Fallback handler definition
 */
export interface FallbackHandler {
  /** Handler ID */
  id: string
  /** Handler name */
  name?: string
  /** Who handles requests at this level */
  assignee: string
  /** Function to determine if handler can handle the context */
  canHandle: (context: Record<string, unknown>) => boolean
  /** Milliseconds to wait for the answer before the next handler is asked. 0 is no limit. */
  timeout: number
  /** Priority (lower = higher priority) */
  priority: number
}

/**
 * Escalation record
 */
export interface EscalationRecord {
  from: string
  to: string
  reason: string
  timestamp: Date
}

/**
 * Escalation audit
 */
export interface EscalationAudit {
  requestId: string
  escalations: EscalationRecord[]
  finalHandler?: string
  completed: boolean
}

/**
 * Execute with fallback result
 */
export interface ExecuteWithFallbackResult {
  /** The handler that answered */
  handlerUsed: string
  /** Whether more than one was asked */
  escalated: boolean
  /** The handlers that were asked, in order */
  escalationPath: string[]
  /** What `ask` returned */
  response?: unknown
}

/**
 * Fallback Chain for human escalation
 */
export class FallbackChain {
  private handlers: FallbackHandler[] = []
  private store?: HumanStore
  private escalationAudits = new Map<string, EscalationAudit>()

  /**
   * Set the store for request management
   */
  setStore(store: HumanStore): void {
    this.store = store
  }

  /**
   * Add a handler to the chain
   *
   * @throws If its `timeout` is negative or NaN
   */
  addHandler(handler: FallbackHandler): void {
    checkDelay('timeout', handler.timeout)
    this.handlers.push(handler)
    // Sort by priority (lower = higher priority)
    this.handlers.sort((a, b) => a.priority - b.priority)
  }

  /**
   * Get all handlers
   */
  getHandlers(): FallbackHandler[] {
    return [...this.handlers]
  }

  /**
   * Find the appropriate handler for a context
   */
  findHandler(context: Record<string, unknown>): FallbackHandler | undefined {
    return this.handlers.find((h) => h.canHandle(context))
  }

  /**
   * Ask the handlers one after the other, by priority, until one answers
   *
   * The next one is asked when `ask` throws, or takes longer than the `timeout` of the handler.
   * An answer that comes later than that is ignored. `canHandle` is called when it is the turn of
   * the handler, which is skipped if it returns false or throws. Its error goes to
   * `console.error`.
   *
   * @throws If there is no `ask`, `maxEscalations` is negative or NaN, or nobody answers. `cause` is
   *   then the last error.
   *
   * @example
   * ```ts
   * const { handlerUsed, response } = await chain.executeWithFallback({
   *   requestId: 'req_1',
   *   context: { amount: 1500 },
   *   // Your function: it sends the request and waits for the answer
   *   ask: (handler, { context }) => askInSlack(handler.assignee, context),
   * })
   * ```
   */
  async executeWithFallback(options: {
    requestId: string
    context: Record<string, unknown>
    /** Asks the assignee of a handler, and returns the answer */
    ask: (
      handler: FallbackHandler,
      request: { requestId: string; context: Record<string, unknown> }
    ) => Promise<unknown>
    /** How many more handlers to ask after the first. By default all of them. */
    maxEscalations?: number
  }): Promise<ExecuteWithFallbackResult> {
    const { requestId, context, ask, maxEscalations = Infinity } = options
    if (typeof ask !== 'function') {
      throw new Error('executeWithFallback() asks nobody by itself: pass a function as `ask`')
    }
    if (!(maxEscalations >= 0)) {
      throw new RangeError(`maxEscalations must be 0 or more, but is ${maxEscalations}`)
    }

    const audit: EscalationAudit = { requestId, escalations: [], completed: false }
    this.escalationAudits.set(requestId, audit)

    const escalationPath: string[] = []
    let failure: { from: string; reason: string } | undefined
    let cause: unknown
    // A copy, because a handler can be added while we wait for an answer
    for (const handler of [...this.handlers]) {
      if (escalationPath.length > maxEscalations) break
      try {
        if (!handler.canHandle(context)) continue
      } catch (error) {
        cause = error
        const what = `canHandle of ${handler.id} failed for request ${requestId}`
        console.error(`[human-in-the-loop] ${what}:`, printableCause(error))
        continue
      }
      if (failure) {
        const { from, reason } = failure
        audit.escalations.push({ from, to: handler.id, reason, timestamp: new Date() })
      }
      escalationPath.push(handler.id)
      const late = new Error(`${handler.id} did not answer within ${handler.timeout} ms`)
      try {
        const response = await withinTime(
          ask(handler, { requestId, context }),
          handler.timeout,
          late
        )
        audit.finalHandler = handler.id
        audit.completed = true
        return {
          handlerUsed: handler.id,
          escalated: escalationPath.length > 1,
          escalationPath,
          response,
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        failure = { from: handler.id, reason: error === late ? 'timeout' : message }
        cause = error
      }
    }

    throw new Error('All fallback handlers exhausted', cause === undefined ? undefined : { cause })
  }

  /**
   * Get escalation audit for a request
   */
  getEscalationAudit(requestId: string): EscalationAudit {
    const audit = this.escalationAudits.get(requestId)
    if (!audit) {
      return {
        requestId,
        escalations: [],
        completed: false,
      }
    }
    return audit
  }

  /**
   * Clear all handlers (for testing)
   */
  clear(): void {
    this.handlers = []
    this.escalationAudits.clear()
  }
}

/**
 * Decision pattern
 */
export interface DecisionPattern {
  type: string
  description: string
  confidence: number
  occurrences: number
  examples?: string[]
}

/**
 * Time-based patterns
 */
export interface TimePatterns {
  peakApprovalDay: string
  approvalsByDay: Record<string, number>
}

/**
 * Dashboard data
 */
export interface DashboardData {
  totalDecisions: number
  approvalRate: number
  overrideRate: number
  averageResponseTime: number
  topDecisionMakers: Array<{ name: string; count: number }>
}

/** Whether a logged decision approves. "disapproved" and "not approved" do not. */
function isApproval(decision: string): boolean {
  return /^\s*approv/i.test(decision)
}

/**
 * Decision Analytics for pattern detection
 */
export class DecisionAnalytics {
  constructor(private logger: DecisionLogger) {}

  /**
   * Detect decision patterns for a decision maker
   */
  detectPatterns(options: { decisionMaker?: string; minOccurrences?: number }): DecisionPattern[] {
    const { decisionMaker, minOccurrences = 3 } = options
    const decisions = this.logger.getAllDecisions()

    let filteredDecisions = decisions
    if (decisionMaker) {
      filteredDecisions = decisions.filter((d) => d.decisionMaker === decisionMaker)
    }

    const patterns: DecisionPattern[] = []

    // Detect consistent rejection pattern
    const rejections = filteredDecisions.filter(
      (d) =>
        d.decision.toLowerCase().includes('reject') || d.decision.toLowerCase().includes('denied')
    )

    if (rejections.length >= minOccurrences) {
      patterns.push({
        type: 'consistent-rejection',
        description: 'Consistently rejects requests',
        confidence: rejections.length / filteredDecisions.length,
        occurrences: rejections.length,
        examples: rejections.slice(0, 3).map((d) => d.context.requestId),
      })
    }

    // Detect consistent approval pattern
    const approvals = filteredDecisions.filter((d) => isApproval(d.decision))

    if (approvals.length >= minOccurrences) {
      patterns.push({
        type: 'consistent-approval',
        description: 'Consistently approves requests',
        confidence: approvals.length / filteredDecisions.length,
        occurrences: approvals.length,
        examples: approvals.slice(0, 3).map((d) => d.context.requestId),
      })
    }

    return patterns
  }

  /**
   * Detect time-based patterns
   */
  detectTimePatterns(decisionMaker: string): TimePatterns {
    const decisions = this.logger.getAllDecisions().filter((d) => d.decisionMaker === decisionMaker)

    const approvalsByDay: Record<string, number> = {
      Sunday: 0,
      Monday: 0,
      Tuesday: 0,
      Wednesday: 0,
      Thursday: 0,
      Friday: 0,
      Saturday: 0,
    }

    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

    for (const decision of decisions) {
      if (isApproval(decision.decision)) {
        // Use the context timestamp (when request was made) for time-based patterns
        const dayIndex = decision.context.timestamp.getDay()
        const day = dayNames[dayIndex]
        if (day !== undefined) {
          approvalsByDay[day] = (approvalsByDay[day] ?? 0) + 1
        }
      }
    }

    // Find peak day
    let peakDay = 'Monday'
    let maxApprovals = 0

    for (const [day, count] of Object.entries(approvalsByDay)) {
      if (count > maxApprovals) {
        maxApprovals = count
        peakDay = day
      }
    }

    return {
      peakApprovalDay: peakDay,
      approvalsByDay,
    }
  }

  /**
   * Get consistency score for a decision maker
   */
  getConsistencyScore(decisionMaker: string): number {
    const decisions = this.logger.getAllDecisions().filter((d) => d.decisionMaker === decisionMaker)

    if (decisions.length === 0) return 0

    // Group by similar inputs and check if decisions are consistent
    const decisionCounts: Record<string, number> = {}

    for (const decision of decisions) {
      const normalized = decision.decision.toLowerCase().trim()
      decisionCounts[normalized] = (decisionCounts[normalized] || 0) + 1
    }

    // Consistency = max frequency / total
    const maxCount = Math.max(...Object.values(decisionCounts))
    return maxCount / decisions.length
  }

  /**
   * Get dashboard data
   */
  getDashboardData(): DashboardData {
    const decisions = this.logger.getAllDecisions()

    const approvals = decisions.filter((d) => isApproval(d.decision))

    const overrides = decisions.filter((d) => d.isOverride)

    // Calculate response times (simplified - using timestamp difference from context)
    const responseTimes = decisions.map(
      (d) => d.timestamp.getTime() - d.context.timestamp.getTime()
    )

    const avgResponseTime =
      responseTimes.length > 0 ? responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length : 0

    // Get top decision makers
    const makerCounts: Record<string, number> = {}
    for (const decision of decisions) {
      makerCounts[decision.decisionMaker] = (makerCounts[decision.decisionMaker] || 0) + 1
    }

    const topDecisionMakers = Object.entries(makerCounts)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)

    return {
      totalDecisions: decisions.length,
      approvalRate: decisions.length > 0 ? approvals.length / decisions.length : 0,
      overrideRate: decisions.length > 0 ? overrides.length / decisions.length : 0,
      averageResponseTime: avgResponseTime,
      topDecisionMakers,
    }
  }

  /**
   * Export decision data for training
   */
  exportForTraining(options: { format?: 'jsonl' | 'json'; includeContext?: boolean }): string {
    const { format = 'jsonl', includeContext = false } = options
    const decisions = this.logger.getAllDecisions()

    const exportData = decisions.map((d) => ({
      input: includeContext ? d.context.inputData : undefined,
      decision: d.decision,
      reasoning: d.reasoning,
    }))

    if (format === 'jsonl') {
      return exportData.map((d) => JSON.stringify(d)).join('\n')
    }

    return JSON.stringify(exportData)
  }
}
