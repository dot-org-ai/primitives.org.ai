---
'services-as-software': minor
---

**Breaking:** a human step of a v3 service that is answered with `choice: 'reject'` ends the invocation with the reason `'evaluator-blocked'`, whatever its `rationale` is. Until now the service delivered the text "reject". A text in `payload` is the reason in the error.

**Breaking:** a human step with the `rationale` `'approval'` or `'regulatory'` goes on only with `choice: 'approve'`. Its request has the choices `'approve'` and `'reject'`, and in `output` what the person approves. The next step gets that output, and not the answer. An answer with another choice, only a `payload`, or nothing fails the invocation. If the person gives you data or a text of their own, use the `rationale` `'physical'`, `'trust'` or `'premium'`, and send it as the `payload`.

With these three, `choice: 'approve'` without a `payload` passes on what the step got, and not the text "approve".
