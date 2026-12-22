import {
  parseApprovalReply as parse,
  type InboundEmail,
  type ParseReplyOptions,
} from '../../src/transports/email.js'

/** Parse a reply as a host does that has verified the domain in From */
export function parseApprovalReply(email: InboundEmail, options?: ParseReplyOptions) {
  const verifiedDomain = /@([^@\s>]+)>?$/.exec(email.from)?.[1]
  return parse({ ...email, ...(verifiedDomain && { verifiedDomain }) }, options)
}
