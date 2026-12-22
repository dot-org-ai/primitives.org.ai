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

Pass the domain that DMARC checked, often called `header.from`, if your provider reports it, and the whole From header as `from`. Refuse messages with several From headers yourself, because the library sees only the value that you pass. Give a Unicode domain in the same form as in From.

A From value that may name more than one person is refused. `eve@example.com, Ann <ann@example.com>` counted as Ann. The same rule applies to the `target` of an email approval or question without `responders`. Names that are not valid without quotes and hold a full domain, as in `Ann @ Acme.com <ann@example.com>`, are refused too, and so are names that combine quotes with a comment, as in `Ann "A" Lee (Legal) <ann@example.com>`. An unquoted `,`, `:`, `@`, `[` or `]` next to an encoded word is accepted only when every encoded word certainly holds no part of an address: `Ann =?utf-8?q?M=C3=BCller?= [Acme] <ann@example.com>` counts, and `=?utf-8?q?eve=40example.com?=, <ann@example.com>` is refused. A malformed word, an unusual charset, or an encoded `@`, `"`, `<`, `>` or `\` is refused there too. Put the whole name in quotes, or encode all of it.

To let delegates or the members of a group address decide, name each person in `responders`. Slack is unchanged.
