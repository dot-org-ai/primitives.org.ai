import type { MDXLD } from 'mdxld'
import type { ThingExpanded } from '../src/types.js'

// Preserve every MDXLD field and require id and type, as the original interface did.
type Document = MDXLD & { id: string; type: string }
type Assert<T extends true> = T
type MutuallyAssignable<A, B> = [A, B] extends [B, A] ? true : false
export type CheckFields = Assert<MutuallyAssignable<keyof ThingExpanded, keyof Document>>
export type CheckValues = Assert<MutuallyAssignable<ThingExpanded, Document>>
