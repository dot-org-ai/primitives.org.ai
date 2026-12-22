---
"ai-tests": patch
"ai-evaluate": patch
---

Make the ai-tests service work over RPC. The runner keeps callbacks that a caller passes over a service binding, and `describe()` waits for a suite whose callback is asynchronous. In `ai-evaluate`, sandboxed tests that run on the `test` binding keep their suite names and hooks, and an assertion fails its test even when the test does not await it.
