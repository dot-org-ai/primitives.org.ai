/**
 * An ISO timestamp with six random digits after the milliseconds. It tells apart two creations of
 * one id in the same millisecond, by callers that share only the database.
 */
export function uniqueTimestamp(date: Date): string {
  const [random] = crypto.getRandomValues(new Uint32Array(1))
  return date.toISOString().replace('Z', `${String(random! % 1e6).padStart(6, '0')}Z`)
}
