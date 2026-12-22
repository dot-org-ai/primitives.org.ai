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
Quoted messages, signatures and struck-out text are not read, and one greeting line
is skipped.

The line with the decision approves only when it holds a decision and plain
courtesies, such as "Approved, thanks". "Approved, the blue one" is no decision.
The lines after it stay as `notes`. They cancel an approval when they contain a word
that usually limits or reverses one, but no parser recognizes every condition, so
show `notes` to a person before acting on the approval.

`HumanRequestProcessor.handleWebhook` applies the same rule and leaves the request
pending when there is no decision, where it used to record a rejection. It also
refuses an email reply that is not from the address that was asked, or that names
another request, and an approval response whose `approved` is not a boolean. The
From header can be forged, so verify the sender (SPF, DKIM or DMARC) first. For a
group address or a delegate, check who may decide and pass an `approval_response`.

`EmailTransport.toApprovalResult` throws when the reply contains no decision, where
it used to return a rejection. An email that names two request IDs now yields none.
Requests sent by `approve()` carry the ID that it reports, on email and Slack.

`EvaluatorPanel` approved any prose answer that did not start with "reject" or
"no". It now follows the rule above and otherwise rejects, so a reviewer who answers in
prose must give the reason on the next line: "approve", then "Clear and complete." Decision
analytics no longer count "disapproved" or "not approved" as approvals.

New export: `readApprovalDecision(text)` in `digital-workers`.
