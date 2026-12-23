---
"digital-workers": minor
"services-as-software": patch
"human-in-the-loop": patch
"ai-workflows": patch
---

**Security fix:** a refusal can no longer approve a request. `parseApprovalReply`
approved any reply whose first line contained "approve", "yes", "ok" or "lgtm",
so "I do not approve", "not ok" and "approved?" all authorized the action.

A reply now approves or refuses only when it says so clearly. A conditional,
mixed, questioning, empty or unrecognized reply is no decision:
`isApprovalResponse` is false and `approved` is absent, so ask the person again.
One greeting line is skipped.

The line with the decision approves only when it holds a decision and plain
courtesies, such as "Approved, thanks". "Approved, the blue one" is no decision.
The lines after it stay as `notes`. They cancel an approval when they contain a word
that usually limits or reverses one, but no parser recognizes every condition, so
show `notes` to a person before acting on the approval.

Only text above the first sign of a quoted or forwarded message can approve. The
requester wrote the quoted text, and a mail client that wraps long lines leaves parts
of it without a quote mark. Text below that sign, and struck-out or hidden HTML, can
stop an approval but never give one. **A decision written below the quote no longer
counts**, so ask that person to write it at the top.

Every line without a quote mark is checked for conditions and kept in `notes`, also one
that looks like a mail header or a signature, or repeats the request. The one exception
is a full copy of the request below a quote sign, as Outlook makes. Legal footers are
kept in `notes` but do not stop an approval. In quoted mail headers, email addresses and
the names of the sender and recipient do not count as conditions.

`parseApprovalReply(email, { sent })` and `parseReply(email, { sent })` accept the email
that was sent, so that its words never approve and its full copy is recognized.
`HumanRequestProcessor` does this itself. Without `sent`, a condition or question in a
request that Outlook quotes stops the approval. A body longer than 200,000 characters gives no decision.

HTML entities in a reply are decoded once: the names of the Latin-1 characters, common
punctuation, `&hearts;`, `&check;`, `&larr;` and `&rarr;`, and all numbers. `Per&ograve; domani` below "APPROVED" stops the approval, as
`Però domani` does. A reply that still holds an entity decides nothing, neither an approval nor
a refusal: a name that is not known here, such as `&omicron;`, one that was encoded twice, as in
`&amp;ograve;`, or one without its semicolon. Links are not checked for this.

CSS escapes in an inline style are decoded before the check for hidden text, because
`d\69splay:none` hides text as `display:none` does. A font name with escapes, as mail clients write
for Chinese fonts, does not hide text. A style with both a comment and a quote mark, bracket or
backslash counts as hidden.

In an HTML reply, a line that starts with ">" outside a quote element is kept in `notes` and
checked for conditions: `APPROVED<br>&gt; but not yet` no longer approves. In plain text, a line
that starts with ">" is still read as a quote and left out.

Request and notification emails now escape the keys and values of `context` and
`metadata`, which were inserted into the HTML unchanged.

`HumanRequestProcessor.handleWebhook` applies the same rule and leaves the request
pending when there is no decision, where it used to record a rejection. It also
refuses an email reply that is not from the address that was asked, or that names
another request, and an approval response whose `approved` is not a boolean. The
From header can be forged, so an email reply also needs `verifiedDomain`, the domain that
passed DMARC. For a group address or a delegate, name each person in `responders`.

`EmailTransport.toApprovalResult` throws when the reply contains no decision, where
it used to return a rejection. An email that names two request IDs now yields none.
Requests sent by `approve()` and `ask()` carry the ID that they report, on email and Slack.

`EvaluatorPanel` approved any prose answer that did not start with "reject" or
"no". It now follows the rule above and otherwise rejects, so a reviewer who answers in
prose must give the reason on the next line: "approve", then "Clear and complete." Decision
analytics no longer count "disapproved" or "not approved" as approvals.

New export: `readApprovalDecision(text)` in `digital-workers`.
