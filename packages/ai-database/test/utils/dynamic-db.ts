/**
 * `DB()` with the types that a test needs when it goes beyond the static types of a schema.
 *
 * `DB()` infers an entity type that requires every field. Some tests check behavior that this type
 * cannot express: create() with fields that generation fills in, hints such as `ideaHint`, schema
 * directives that are not strings, the system entities, and seed(). `dynamicDB()` runs the same
 * code, and types each field value as `unknown`.
 */

import {
  DB,
  type CreateEntityOptions,
  type DatabaseSchema,
  type DBOptions,
  type DBResult,
  type DraftOptions,
  type EntityOperations,
  type PipelineEntityOperations,
  type ReferenceSpec,
  type ResolveOptions,
} from '../../src/index.js'
import type { DBPromise } from '../../src/ai-promise-db.js'
import type { NLQueryFn, SeedResult } from '../../src/schema.js'

/** Field values of an entity, before the types of the fields are known */
export type DynamicData = Record<string, unknown>

/** An entity whose fields have to be narrowed before use */
export interface DynamicEntity {
  $id: string
  $type: string
  [field: string]: unknown
}

type DynamicSchema = Record<string, Record<string, unknown>>

type DynamicRecord<TFields> = DynamicEntity & { [K in keyof TFields]: unknown }

type DynamicOperations<T> = Omit<
  PipelineEntityOperations<T>,
  'create' | 'draft' | 'find' | 'forEach' | 'resolve' | 'update' | 'upsert'
> & {
  create(data: DynamicData, options: DraftOnly): Promise<DynamicDraft<T>>
  create(data: DynamicData, options?: CreateEntityOptions): Promise<T>
  create(id: string, data: DynamicData, options?: CreateEntityOptions): Promise<T>
  draft(data: DynamicData, options?: DraftOptions): Promise<DynamicDraft<T>>
  find(where: DynamicData): DBPromise<T[]>
  forEach: PipelineEntityOperations<T>['forEach'] & EntityOperations<T>['forEach']
  resolve(draft: DynamicDraft<T>, options?: ResolveOptions): Promise<DynamicResolved<T>>
  update(id: string, data: DynamicData): Promise<T>
  upsert(id: string, data: DynamicData): Promise<T>
  /** Only present at runtime when the entity has a `$seed` */
  seed(): Promise<SeedResult>
} & NLQueryFn<T>

type DraftOnly = CreateEntityOptions & { draftOnly: true }

type DynamicDraft<T> = T & {
  $phase: 'draft'
  $refs: Record<string, ReferenceSpec | ReferenceSpec[]>
}

type DynamicResolved<T> = T & {
  $phase: 'resolved'
  $errors?: Array<{ field: string; error: string }>
}

/** Entities that DB() adds to every schema */
type SystemEntities = Record<'Edge' | 'Noun' | 'Verb', DynamicData>

type DynamicDB<TSchema> = {
  [K in keyof (TSchema & SystemEntities)]: DynamicOperations<
    DynamicRecord<(TSchema & SystemEntities)[K]>
  >
} & Omit<DBResult<Record<never, never>>, 'db'>

export function dynamicDB<TSchema extends DynamicSchema>(
  schema: TSchema,
  options?: DBOptions
): DynamicDB<TSchema> & { db: DynamicDB<TSchema> } {
  return DB(schema as unknown as DatabaseSchema, options) as unknown as DynamicDB<TSchema> & {
    db: DynamicDB<TSchema>
  }
}
