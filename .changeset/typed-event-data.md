---
'ai-workflows': minor
---

A handler of `$.on` can give its data a type: `$.on.Order.placed((order: Order, $) => …)`. TypeScript refused any type but `unknown` and `any`. The type is what the handler expects, and nothing checks the data against it. Data without a type is still `unknown`.

**Breaking:** a test double of `$.on` that you wrote by hand and typed as `OnProxy` no longer compiles if its methods take an `EventHandler`; `vi.fn()` does.
