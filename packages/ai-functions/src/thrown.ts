import { thrownMessage } from '@org.ai/types'

/** The error itself, or for anything else that was thrown an error with it as its `cause` */
export function thrownError(thrown: unknown, subject: string): Error {
  return thrown instanceof Error
    ? thrown
    : new Error(thrownMessage(thrown, subject), { cause: thrown })
}
