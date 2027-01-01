/**
 * Compile-time checks for the short names of the business entity types, which the documentation of
 * `org.ai` imports. Run by `pnpm typecheck` through tsconfig.types.json.
 */

import {
  Business,
  Goals,
  type Company,
  type Customer,
  type CustomerEntityType,
  type Employee,
  type EmployeeType,
  type GoalDefinition,
  type BusinessDefinition,
  type Org,
  type Organization,
} from '../src/index.js'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
  ? true
  : false
const check = <T extends true>(..._proof: T[]) => {}

check<Equal<Business, BusinessDefinition>>()
check<Equal<Company, Organization>>()
check<Equal<Org, Organization>>()
check<Equal<Goals, GoalDefinition[]>>()
check<Equal<Employee, EmployeeType>>()
check<Equal<Customer, CustomerEntityType>>()

// `Business` and `Goals` are still functions, and each returns the type of its name
const _business: Business = Business({ name: 'Acme' })
const _goals: Goals = Goals([{ name: 'Launch' }])
