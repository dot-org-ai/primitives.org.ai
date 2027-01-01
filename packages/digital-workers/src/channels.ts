/**
 * The channels over which a person is asked.
 *
 * @internal
 */
import type { ContactChannel, Contacts, PendingRequest } from './types.js'

/**
 * Ask over the first channel that takes the message: those that `via` names, in order, or
 * without `via` the first contact. A channel that `via` does not name is never used instead.
 *
 * @param purpose - What the channel is for, to complete "No valid channel available …"
 * @returns If the only fault is that a transport is missing, the answer of the first such
 *   channel, whose `pending` has the reasons
 * @throws If no channel can be used, or none took the message and at least one failed. The
 *   error names each channel and its reason. If one took too long, the error has the `requestId`.
 */
export async function askOverChannels<T extends { pending: PendingRequest }>(
  purpose: 'to ask' | 'to get an approval',
  via: ContactChannel | ContactChannel[] | undefined,
  contacts: Contacts,
  send: (channel: ContactChannel) => Promise<T>
): Promise<T & { channel: ContactChannel }> {
  const channels =
    via === undefined ? (Object.keys(contacts) as ContactChannel[]).slice(0, 1) : [via].flat()
  let unsent: (T & { channel: ContactChannel }) | undefined
  const reasons: string[] = []
  const errors: Error[] = []
  for (const channel of channels) {
    if (contacts[channel] === undefined) {
      reasons.push(`there is no contact for ${channel}`)
      continue
    }
    try {
      const response = { ...(await send(channel)), channel }
      if (response.pending.sent) return response
      unsent ??= response
      reasons.push(`no transport is registered for ${channel}`)
    } catch (error) {
      const failure = error instanceof Error ? error : new Error(String(error))
      errors.push(failure)
      reasons.push(failure.message)
    }
  }
  const reason = reasons.join('; ')
  if (errors[0]) throw reasons.length === 1 ? errors[0] : new ChannelsFailed(errors, reason)
  if (unsent) return { ...unsent, pending: { sent: false, reason } }
  const nothing = via === undefined ? 'there is no contact' : 'via is an empty list'
  throw new Error(`No valid channel available ${purpose}: ${reason || nothing}`)
}

/** The error for a transport that hangs. Another channel can still be tried. */
export class TookTooLong extends Error {
  constructor(channel: ContactChannel, timeout: number | undefined, readonly requestId: string) {
    super(
      `The transport for ${channel} did not take the message within ${timeout} ms. It may still arrive.`
    )
  }
}

/** The error when several channels failed. It has the `requestId` if one took too long. */
class ChannelsFailed extends AggregateError {
  readonly requestId?: string
  constructor(errors: Error[], message: string) {
    super(errors, message)
    const late = errors.find((error) => error instanceof TookTooLong)
    if (late) this.requestId = late.requestId
  }
}

/**
 * The ID of a request that may still arrive, because a transport took too long. An error of a
 * transport can have a `requestId` too, but that is the ID of its own service.
 */
export const lateRequestId = (error: unknown): string | undefined =>
  error instanceof TookTooLong || error instanceof ChannelsFailed ? error.requestId : undefined
