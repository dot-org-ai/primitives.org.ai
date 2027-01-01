---
'services-as-software': minor
---

When an action could not be logged, the warning no longer prints the fields of the error, which can hold the keys of a request. It goes to the logger of `configureLogger()` from `ai-functions`, which gets the whole error.
