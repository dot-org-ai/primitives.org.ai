/**
 * Organizational types. They are defined in `@org.ai/types`.
 */

// Role types
export type { Role, BusinessRoleType, RoleWorkerType } from '@org.ai/types'
export { isRole, createRole } from '@org.ai/types'

// Team types
export type {
  Team,
  TeamMember,
  TeamLead,
  Channel,
  MemberType,
  MemberStatus,
  MemberAvailability,
} from '@org.ai/types'
export { isTeam, createTeam } from '@org.ai/types'

// Goal types
export type { Goal, Goals, GoalStatus, GoalCategory, GoalPriority } from '@org.ai/types'
export { isGoal } from '@org.ai/types'

// KPI types
export type {
  KPI,
  KPIDefinition,
  KPICategory,
  KPITrend,
  KPIFrequency,
  KPIHistoryEntry,
} from '@org.ai/types'
export { isKPI } from '@org.ai/types'

// OKR types
export type { OKR, KeyResult, OKRStatus, KeyResultStatus } from '@org.ai/types'
export { isOKR } from '@org.ai/types'
