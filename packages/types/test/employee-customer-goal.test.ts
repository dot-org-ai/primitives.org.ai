import { describe, expect, it } from 'vitest'
import {
  CUSTOMER_TYPE,
  EMPLOYEE_TYPE,
  GOAL_TYPE,
  calculateGoalProgress,
  createCustomerType,
  createEmployeeType,
  createGoalType,
  getGoalsAtRisk,
  getGoalsByOwner,
  getGoalsByStatus,
  isCustomerType,
  isEmployeeType,
  isGoalType,
  rollupGoalProgress,
  type CustomerEntityType,
  type EmployeeType,
  type GoalEntityType,
} from '../src/index.js'

const employee = () =>
  createEmployeeType({
    firstName: 'Ada',
    lastName: 'Smith',
    email: 'ada@example.com',
    employmentType: 'full-time',
  })

const customer = () =>
  createCustomerType({ name: 'Acme', email: 'hi@acme.example', segment: 'enterprise' })

const goal = (fields: Partial<GoalEntityType> = {}) =>
  createGoalType({ name: 'Grow', priority: 'high', ...fields })

describe('EmployeeType', () => {
  it('starts active, hired now, with a generated id', () => {
    const created: EmployeeType = employee()
    expect(created).toMatchObject({ $type: EMPLOYEE_TYPE, status: 'active' })
    expect(created.hireDate).toBeInstanceOf(Date)
    expect(created.$id).not.toBe(employee().$id)
  })

  it('keeps the given values and leaves absent ones out', () => {
    const created = createEmployeeType({ ...employee(), $id: 'urn:ada', managerId: 'urn:bo' })
    expect(created).toMatchObject({ $id: 'urn:ada', managerId: 'urn:bo' })
    expect(created).not.toHaveProperty('salary')
  })

  it('requires an email address', () => {
    expect(() => createEmployeeType({ ...employee(), email: '' })).toThrow('email is required')
  })

  it('is recognised by its guard', () => {
    expect(isEmployeeType(employee())).toBe(true)
    expect(isEmployeeType({ ...employee(), status: 'asleep' })).toBe(false)
    expect(isEmployeeType({ ...employee(), employmentType: 'volunteer' })).toBe(false)
    expect(isEmployeeType(customer())).toBe(false)
    expect(isEmployeeType(null)).toBe(false)
  })
})

describe('CustomerEntityType', () => {
  it('starts as a prospect with a generated id', () => {
    const created: CustomerEntityType = customer()
    expect(created).toMatchObject({ $type: CUSTOMER_TYPE, status: 'prospect' })
    expect(created.$id).not.toBe(customer().$id)
  })

  it('requires a name', () => {
    expect(() => createCustomerType({ ...customer(), name: '' })).toThrow('name is required')
  })

  it('is recognised by its guard', () => {
    expect(isCustomerType(customer())).toBe(true)
    expect(isCustomerType({ ...customer(), segment: 'unknown' })).toBe(false)
    expect(isCustomerType({ ...customer(), status: 'unknown' })).toBe(false)
    expect(isCustomerType(employee())).toBe(false)
    expect(isCustomerType(undefined)).toBe(false)
  })
})

describe('GoalEntityType', () => {
  it('starts active without progress', () => {
    const created: GoalEntityType = goal()
    expect(created).toMatchObject({ $type: GOAL_TYPE, status: 'active', progress: 0 })
  })

  it('is recognised by its guard', () => {
    expect(isGoalType(goal())).toBe(true)
    expect(isGoalType({ ...goal(), priority: 'someday' })).toBe(false)
    expect(isGoalType({ ...goal(), progress: '50' })).toBe(false)
    expect(isGoalType(employee())).toBe(false)
  })

  it('computes progress from its values, or else uses the stored progress', () => {
    expect(calculateGoalProgress(goal({ targetValue: 200, currentValue: 50 }))).toBe(25)
    expect(calculateGoalProgress(goal({ progress: 40 }))).toBe(40)
  })

  it('rolls up the progress of its children', () => {
    const children = [goal({ progress: 100, weight: 3 }), goal({ progress: 20, weight: 1 })]
    expect(rollupGoalProgress(goal(), children)).toBe(60)
    expect(rollupGoalProgress(goal(), children, { weighted: true })).toBe(80)
    expect(rollupGoalProgress(goal(), [])).toBe(0)
  })

  it('can be found by owner, status and risk', () => {
    const late = goal({ status: 'behind', ownerId: 'urn:ada' })
    const risky = goal({ status: 'at-risk' })
    const goals = [goal(), late, risky]
    expect(getGoalsByOwner(goals, 'urn:ada')).toEqual([late])
    expect(getGoalsByStatus(goals, 'at-risk')).toEqual([risky])
    expect(getGoalsAtRisk(goals)).toEqual([late, risky])
  })
})
