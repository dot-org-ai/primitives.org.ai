/**
 * The error of a method that created a record and then failed. It has the ID of the record as a field,
 * so that the caller can finish or delete the record. Another call would make a second one.
 *
 * @param text - Such as `Stripe created the invoice in_1, but …`
 * @param id - Such as `{ invoiceId: 'in_1' }`
 * @param cause - The error of the step that failed
 */
export function createdInPart<T extends Record<string, string>>(
  text: string,
  id: T,
  cause: unknown
): Error & T {
  return Object.assign(new Error(text, { cause }), id)
}
