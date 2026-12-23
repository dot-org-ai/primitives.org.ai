---
'services-as-software': minor
---

**Breaking:** `Service.asRPC()` throws, because it is not supported yet. It returned an object with only the name and version of the service. The documentation now says that the handlers of `on()`, `every()` and `queue()` are only stored, and that nothing runs them.
