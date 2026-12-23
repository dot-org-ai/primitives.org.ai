---
'ai-functions': minor
'services-as-software': minor
---

A generative step of a service sends its `cost-incurred` event also when its answer was cut off or does not fit the schema, before it fails. Such an answer is paid for, but no event said so. Sums over these events can therefore be higher.

An error of `generateObject()` about an answer now has its `providerMetadata`. If the answer does not fit the schema, it also has the `usage` of all steps of the call.
