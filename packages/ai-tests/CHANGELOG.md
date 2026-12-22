# ai-tests

## 2.6.0

### Minor Changes

- 1ea342e: Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

  `ai-evaluate` now uses `open()` on its `test` binding.

### Patch Changes

- 6cfb42b: Make the ai-tests service work over RPC. The runner keeps callbacks that a caller passes over a service binding, and `describe()` waits for a suite whose callback is asynchronous. In `ai-evaluate`, sandboxed tests that run on the `test` binding keep their suite names and hooks, and an assertion fails its test even when the test does not await it.

## 2.5.0

## 2.4.0

## 2.3.0

## 2.1.3

## 2.1.1

## 2.0.3

### Patch Changes

- Updated dependencies
  - rpc.do@0.2.0

## 2.0.2

## 2.0.1
