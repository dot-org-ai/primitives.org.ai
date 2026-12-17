/** Native TypeScript, JSON and YAML share one serializable feature model. */
export type List<T> = readonly [T, ...T[]]
export type Lines = string | List<string>
export type Step = `${'Given' | 'When' | 'Then' | 'And' | 'But'} ${string}`
export type Row = Readonly<Record<string, string>>

export type Identity<T extends string> = {
  $context: 'https://schema.org.ai'
  $type: T
  $id: string
}
type Plain = { $context?: never; $type?: never; $id?: never }

export type Scalar = string | number | boolean
type InputType = 'string' | 'number' | 'boolean'
type Phase = 'given' | 'when' | 'then'
type OneOrMany<T> = T | List<T>
export type Predicate = Readonly<Record<string, Scalar>> & { use?: never; with?: never }
export type PredicateDefinition = string | { type: InputType; pattern: string }
export type Predicates = Readonly<
  Record<string, Partial<Record<Phase, Readonly<Record<string, PredicateDefinition>>>>>
>
export type Use = {
  use: string
  with?: Readonly<Record<string, Scalar>>
}
export type Condition = string | Predicate
export type Expectation = Condition | Use

type AssertionBody = {
  inputs?: Readonly<Record<string, InputType>>
  then: OneOrMany<Expectation>
}
export type LinkedAssertion = Identity<'Assertion'> & AssertionBody
export type Assertion = LinkedAssertion | (Plain & AssertionBody)
export type Assertions = Readonly<Record<string, Assertion>>

type ScenarioBody<Given, When, Then> = {
  scenario: string
  examples?: List<Row>
} & (
  | {
      given?: OneOrMany<string | Given>
      when?: OneOrMany<string | When>
      then: OneOrMany<string | Then | Use>
      steps?: never
    }
  | { steps: List<Step>; given?: never; when?: never; then?: never }
)
export type Scenario = ScenarioBody<Predicate, Predicate, Predicate>

type FeatureBody<S, Id extends string = string> = {
  feature: string
  vocabulary: List<Id>
  scenarios: List<S>
}
export type LinkedFeature = Identity<'Feature'> & FeatureBody<Scenario>
export type Feature = LinkedFeature | (Plain & FeatureBody<Scenario>)

type ValueOf<D> = D extends { type: 'number' }
  ? number
  : D extends { type: 'boolean' }
  ? boolean
  : string
type Fields<P, F extends Phase> = {
  [V in keyof P]: P[V] extends Record<F, infer M>
    ? {
        [K in keyof M]: Record<K, ValueOf<M[K]>> & {
          [J in Exclude<keyof M, K>]?: F extends 'when' ? never : ValueOf<M[J]>
        }
      }[keyof M]
    : never
}[keyof P]

/** Infer permitted keys and scalar values from a literal host predicate registry. */
export type FeatureFor<P extends Predicates> = (Plain | Identity<'Feature'>) &
  FeatureBody<
    ScenarioBody<Fields<P, 'given'>, Fields<P, 'when'>, Fields<P, 'then'>>,
    Extract<keyof P, string>
  >

export interface RenderOptions {
  assertions?: Assertions
  predicates?: Predicates
}

/** Validates decoded data and renders standalone Gherkin without executing any author code. */
export function toGherkin(feature: unknown, options?: RenderOptions): string
/** Projects an English Cucumber GherkinDocument in the compact subset. */
export function fromDocument(document: unknown): Feature
