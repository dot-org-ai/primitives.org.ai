import { printableError, thrownError } from '@org.ai/types'

/**
 * What the console may print of anything that the application threw. An error of an HTTP client has the
 * request and its headers in its fields, so these are left out.
 *
 * @internal
 */
export const printableCause = (thrown: unknown): Error => printableError(thrownError(thrown))
