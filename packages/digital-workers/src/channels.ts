/**
 * The channels over which a person is asked.
 *
 * @internal
 */
import type { ContactChannel, Contacts, PendingRequest } from './types.js'

/**
 * The channels to try, in order: those that `via` names and the contacts have, or without
 * `via` the first contact.
 *
 * @throws If there is none. A channel that `via` does not name is never used instead.
 */
function channelsFor(
  via: ContactChannel | ContactChannel[] | undefined,
  contacts: Contacts
): ContactChannel[] {
  const channels =
    via === undefined
      ? (Object.keys(contacts) as ContactChannel[]).slice(0, 1)
      : [via].flat().filter((channel) => contacts[channel] !== undefined)
  if (channels.length > 0) return channels
  const named = via === undefined ? '' : `: there is no contact for ${[via].flat().join(' or ')}`
  throw new Error(`No valid channel available to ask${named || ', because there is no contact'}`)
}

/**
 * Ask over the first channel that takes the message.
 *
 * @returns If no channel has a transport, the answer of the first, which says so
 * @throws If no channel took the message and at least one failed
 */
export async function askOverChannels<T extends { pending: PendingRequest }>(
  via: ContactChannel | ContactChannel[] | undefined,
  contacts: Contacts,
  send: (channel: ContactChannel) => Promise<T>
): Promise<T & { channel: ContactChannel }> {
  let unsent: (T & { channel: ContactChannel }) | undefined
  const errors: Error[] = []
  for (const channel of channelsFor(via, contacts)) {
    try {
      const response = { ...(await send(channel)), channel }
      if (response.pending.sent) return response
      unsent ??= response
    } catch (error) {
      errors.push(error instanceof Error ? error : new Error(String(error)))
    }
  }
  if (errors.length > 1) throw new AggregateError(errors, errors.map((e) => e.message).join('; '))
  if (errors[0]) throw errors[0]
  return unsent!
}

/** The error for a transport that hangs. Another channel can still be tried. */
export const tookTooLong = (channel: ContactChannel, timeout: number | undefined) =>
  `The transport for ${channel} did not take the message within ${timeout} ms. It may still arrive.`
