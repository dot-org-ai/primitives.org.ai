import {
  parseApprovalReply as parse,
  type InboundEmail,
  type ParseReplyOptions,
} from '../../src/transports/email.js'

/** Parse a reply for which the mail provider reported a DMARC pass for example.com */
export function parseApprovalReply(email: InboundEmail, options?: ParseReplyOptions) {
  return parse({ verifiedDomain: 'example.com', ...email }, options)
}
