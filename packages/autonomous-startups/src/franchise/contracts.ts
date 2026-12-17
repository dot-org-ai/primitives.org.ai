import type {
  ActingAgent,
  AgentProfile,
  Appointment,
  AssignmentScope,
  Assignment,
  FranchiseDefinition,
  FranchiseOffer,
  FranchiseStep,
  OperatingModel,
  OperationCheckResult,
} from 'business-as-code/franchise'
import type { BookScope } from 'business-as-code/finance'
import type { Participation } from './score.js'

export interface Deployment {
  readonly release: string
  /** Independently chosen by the host using the company's applicable obligations. */
  readonly profile: OperatingModel
  readonly definition: FranchiseDefinition
  readonly staff: readonly { role: string; appointment: Appointment }[]
  /** Exactly one collection step per paid offer. No charge for a free offer. */
  readonly collection: Readonly<Record<string, string>>
}

export interface Acceptance {
  /** Stable buyer commitment and authorization for these exact terms. */
  readonly id: string
  readonly customer: string
  readonly offer: string
  readonly release: string
  readonly terms: FranchiseOffer
  readonly request: string
}

export interface Knowledge {
  readonly name: string
  readonly value: string
  readonly source: string
  /** Only the named roles receive this fact in their agent context. */
  readonly roles: readonly string[]
}

export interface Job {
  readonly owner: BookScope
  readonly order: Acceptance
  readonly step: FranchiseStep
  readonly due: number
  readonly knowledge: readonly Knowledge[]
  readonly inputs: Readonly<Record<string, string>>
}

/** The immutable instruction stored before crossing a provider boundary. */
export interface Instruction {
  readonly preparedAt: number
  readonly key: string
  readonly job: Job
  readonly author: ActingAgent
  readonly proposal: string
  readonly charge: FranchiseOffer['price'] | null
}

export interface Receipt {
  /** Time of the external effect, even if its reply arrived next month. */
  readonly occurredAt: number
  readonly key: string
  readonly id: string
  readonly evidence: string
  readonly output: string
  readonly paid: FranchiseOffer['price'] | null
  readonly work: Participation
}

/** The host authenticates buyers, observations, clocks, principals and external receipts.
 * Only propose runs inside the agent sandbox. Never pass it a journal or effect port. */
export interface FranchiseHost {
  now(): number
  readiness(
    scope: AssignmentScope,
    order: Acceptance,
    facts: readonly Knowledge[],
    plan: Omit<Deployment, 'staff'> & { readonly staff: readonly Assignment[] }
  ): readonly OperationCheckResult[]
  propose(agent: AgentProfile, job: Job): Promise<string>
  approve(instruction: Instruction): boolean
  /** Unknown means wait. An absent result must be authoritative. */
  lookup(instruction: Instruction): Promise<Receipt | 'absent' | 'unknown'>
  /** The provider must deduplicate concurrent requests by key and immutable payload. */
  perform(instruction: Instruction): Promise<Receipt>
  verify(instruction: Instruction, receipt: Receipt): boolean
}
