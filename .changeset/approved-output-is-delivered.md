---
'services-as-software': minor
---

A v3 service delivers exactly the output that a person approved. Until now, whoever read the `clarification-needed` event, or the step itself, could still change that output before or after the approval, and the service delivered the change. The `output` in the request is now a copy, one for each reader. To correct an output, refuse it.

**Breaking:** an output that a person has to approve must be plain data: objects, arrays, primitive values, `Date`, `Map`, `Set`, `ArrayBuffer` and typed arrays. With a function or an instance of a class in it, the invocation fails before it asks. Return data from the step, such as `{ total: invoice.total }` in place of `invoice`.
