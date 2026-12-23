/**
 * The types of `db.Noun`, `db.Verb` and `db.Edge`. Each is a `type`, because an interface is no
 * `Record<string, unknown>` for TypeScript.
 */
import type { PipelineEntityOperations } from '../schema.js'
import type { Noun, Verb } from '../types.js'
import type { NLQueryFn } from './types.js'

/** What `db.Noun` has for each type of the schema. Its id is the name of the type. */
export type NounEntity = {
  $id: string
  $type: 'Noun'
  /** `'BlogPost'` */
  name: string
  /** `'blog post'` */
  singular: string
  /** `'blog posts'` */
  plural: string
  /** `'blog-post'` */
  slug: string
  /** `'blog-posts'` */
  slugPlural: string
  description?: string | undefined
  properties?: Noun['properties'] | undefined
  relationships?: Noun['relationships'] | undefined
  actions?: Noun['actions'] | undefined
  events?: Noun['events'] | undefined
  metadata?: Record<string, unknown> | undefined
}

/** What `db.Verb` has for each standard verb. Its id is the action, such as `'create'`. */
export type VerbEntity = { [K in keyof Verb]: Verb[K] } & { $id: string; $type: 'Verb' }

/**
 * What `db.Edge` has for each relation of the schema. Its id is such as `'Post:author'`. A union has
 * one for each type, and those after the first have an id such as `'Post:author:Company'`.
 */
export type EdgeEntity = {
  $id: string
  $type: 'Edge'
  /** The type that points: `'Post'` */
  from: string
  /** The field: `'author'` */
  name: string
  /** The type that it points to: `'Author'` */
  to: string
  backref?: string | undefined
  /** `'many-to-one'`, `'one-to-many'` or `'many-to-many'` */
  cardinality: string
  /** `'forward'` or `'backward'` */
  direction: string
  /** `'exact'` or `'fuzzy'` */
  matchMode?: string | undefined
}

/** These records come from the schema, so they can only be read */
type ReadOperations<T> = Pick<
  PipelineEntityOperations<T>,
  'get' | 'list' | 'find' | 'search' | 'first' | 'forEach'
> &
  NLQueryFn<T>

export type SystemEntities = {
  /** The types of the schema */
  readonly Noun: ReadOperations<NounEntity>
  /** The standard verbs, with their forms */
  readonly Verb: ReadOperations<VerbEntity>
  /** The relations between the types of the schema */
  readonly Edge: ReadOperations<EdgeEntity>
}
