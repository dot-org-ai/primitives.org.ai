---
'digital-workers': minor
---

**Security fix, and hosts that receive email must change their code:** an email reply decides nothing unless the host says that it verified the sender. Anyone could approve a request by forging the From header.

`WebhookPayload` and `InboundEmail` have a new `verifiedDomain`. **Set it to the domain in From, only when your mail provider or your own mail server reports that the message passed DMARC.**

- Do not copy the result from an `Authentication-Results` header that the sender could have written. Such a header counts only if your own server added it, and removes any that arrive under its name.
- An SPF or DKIM pass for another domain than the one in From proves nothing about the sender. The library therefore compares `verifiedDomain` with the domain in From.

Until you set it, email replies stop working, and requests stay pending:

- `HumanRequestProcessor.handleWebhook()` refuses an `email_reply`, for approvals, refusals and questions, and returns the reason.
- `parseApprovalReply()` and `EmailTransport.parseReply()` return no decision, and `senderVerified: false`. Ask a person again only when `senderVerified` is true, because a forged From address may belong to somebody else.
- `toApprovalResult()` throws, and `isApproved()` and `isRejected()` return false, also for a reply that an earlier release parsed.

A From header that names several people is refused. `eve@example.com, Ann <ann@example.com>` counted as Ann.

To let delegates or the members of a group address decide, name each person in `responders`. Slack is unchanged.
