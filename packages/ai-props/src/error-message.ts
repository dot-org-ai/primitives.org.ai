/** The message of what was thrown, which can be anything, also something that throws when you read it */
export function messageOf(error: unknown): string {
  try {
    return error instanceof Error ? `${error.message}` : String(error)
  } catch {
    return 'an error that cannot be shown'
  }
}
