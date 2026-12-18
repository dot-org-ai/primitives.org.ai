import type { BehaviorCase, BehaviorStep, BoundStep } from '@graphdl/core/behavior'
import type { Feature, RenderOptions } from './feature.mjs'
export * from './feature.mjs'

export interface Vocabulary {
  id: string
  steps: readonly {
    phase: 'given' | 'when' | 'then'
    pattern: string
    op: string
  }[]
}

export interface CompileOptions {
  uri?: string
  vocabulary: Vocabulary | readonly Vocabulary[]
}

export interface Cases {
  uri: string
  cases: readonly (BehaviorCase<BehaviorStep> & { scenarioLine?: number })[]
  documents?: readonly { ast?: unknown }[]
}

export interface Plan {
  uri: string
  vocabulary: string | string[]
  cases: (BehaviorCase<BoundStep> & {
    scenarioLine: number
    proposedPolicy: 'required' | 'warn'
  })[]
}

export function fromGherkin(source: string, options?: { uri?: string }): Feature
export function compileStructuredFeature(
  data: unknown,
  options: CompileOptions & RenderOptions
): Plan
export function compileFeature(source: string, options: CompileOptions): Plan
export function compileCases(document: Cases, options: Pick<CompileOptions, 'vocabulary'>): Plan

type Status = 'pass' | 'fail' | 'inconclusive'
export function verify(bundle: {
  claims: readonly { id: string; expected: unknown }[]
  observations: readonly { id: string; actual: unknown }[]
}): {
  attested: false
  status: Status
  passed: boolean
  checks: { id: string; expected: unknown; actual?: unknown; status: Status }[]
}
