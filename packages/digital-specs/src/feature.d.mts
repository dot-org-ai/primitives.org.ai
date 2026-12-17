/** Native TypeScript, JSON and YAML share one serializable feature model. */
export type List<T> = readonly [T, ...T[]]
export type Lines = string | List<string>
export type Step = `${'Given' | 'When' | 'Then' | 'And' | 'But'} ${string}`
export type Row = Readonly<Record<string, string>>

export interface Identity<T extends string> {
  $context: 'https://schema.org.ai'
  $type: T
  $id: string
}
type Plain = { $context?: never; $type?: never; $id?: never }

export interface Use {
  use: string
  with?: Readonly<Record<string, string | number | boolean>>
}

type AssertionBody = {
  inputs?: Readonly<Record<string, 'string' | 'number' | 'boolean'>>
  then: Lines
}
export type LinkedAssertion = Identity<'Assertion'> & AssertionBody
export type Assertion = LinkedAssertion | (Plain & AssertionBody)
export type Assertions = Readonly<Record<string, Assertion>>

export type Scenario = {
  scenario: string
  examples?: List<Row>
} & (
  | { given?: Lines; when?: Lines; then: string | Use | List<string | Use>; steps?: never }
  | { steps: List<Step>; given?: never; when?: never; then?: never }
)

type FeatureBody = {
  feature: string
  vocabulary: List<string>
  scenarios: List<Scenario>
}
export type LinkedFeature = Identity<'Feature'> & FeatureBody
export type Feature = LinkedFeature | (Plain & FeatureBody)

export interface RenderOptions {
  assertions?: Assertions
}

/** Validates decoded data and renders standalone Gherkin without executing any author code. */
export function toGherkin(feature: unknown, options?: RenderOptions): string
/** Projects an English Cucumber GherkinDocument in the compact subset. */
export function fromDocument(document: unknown): Feature
