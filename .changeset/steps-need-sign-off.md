---
'services-as-software': minor
---

**Breaking:** a step of a v3 service that needs the sign-off of a person now asks for it, and nothing is delivered without the approval. Until now such a step was delivered without any review. This concerns:

- an agentic step with `mode: 'manual'` or `mode: 'supervised'`, whatever its `signOff` is, and one with `signOff: 'human'`
- any agentic, code or generative step with `oversight: { mode: 'manual' }` or `'supervised'`

After the work of the step, `handle.events` has a `clarification-needed` event. Its `request` has the `output` and the choices `'approve'` and `'reject'`. Answer it with `handle.clarify({ requestId, choice: 'approve' })`. Later steps and previews get the output only after that. The invocation fails:

- with the reason `'evaluator-blocked'` after `'reject'`. A text in `payload` is the reason in the error.
- with the reason `'timeout'` without an answer in time. **That is only 30 seconds by default**, so set `clarificationTimeout`.
- if nobody reads `handle.events` within five seconds after the question.
- if the answer is neither of the two choices.

The model and the tools of the step have run by then: a refusal does not undo what a tool did, and `cost-incurred` still reports the cost. If no person has to approve a step, set `mode: 'autonomous'`, also in its `oversight`, and leave out `signOff: 'human'`.

**Breaking:** `verify()` fails for a service with such a step, or with a human step, unless you pass the new option `onClarification`, which answers the request. A human step failed there after 30 seconds before.

The `delivered` event has `notReviewed: true` if an agentic step has the `signOff` `'self'`, `'peer'` or `'panel'`, because nothing does these reviews yet.
