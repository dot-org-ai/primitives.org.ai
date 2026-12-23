import { thrownMessage } from '@org.ai/types'

/** The message of an error, or what anything else that was thrown says, without its other fields */
export function errorMessage(thrown: unknown): string {
  return (thrown instanceof Error && thrown.message) || thrownMessage(thrown, 'The tool')
}
