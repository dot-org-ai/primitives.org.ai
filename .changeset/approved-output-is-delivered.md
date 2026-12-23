---
'services-as-software': minor
---

A v3 service delivers exactly the output that a person approved. Until now, whoever read the `clarification-needed` event, or the step itself, could still change that output before or after the approval, and the service delivered the change. The `output` in the request is now a copy, one for each reader. To correct an output, refuse it.

After an approval, each reader of the `delivered` event and `handle.result` have a payload of their own. They shared one object, so a reader could change what the others got. The previews of such a service are copies too, one for all readers. This does not apply to a payload that is not plain data, which only a step after the approval can return, and to a service without an approval.

**Breaking:** an output that a person has to approve must be plain data: objects, arrays, primitive values, `Date`, `Map`, `Set`, `ArrayBuffer` and typed arrays. With a function, an instance of a class (also of a subclass of `Array`), a symbol as a key or an array or typed array with other fields in it, or more than 1,000 levels deep, the invocation fails before it asks. So it does for a field that is not enumerable. Return data from the step, such as `{ total: invoice.total }` in place of `invoice`.
