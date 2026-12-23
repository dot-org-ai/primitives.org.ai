---
'ai-evaluate': patch
---

`evaluate()` and `createLocalRuntime()` read each option once, at the call, and no longer lose one that is inherited, comes from a getter of a class, or is not enumerable. Before, such a `fetch: false` was lost and the script could reach the network; `limits`, `outboundRpc`, `timeout` and the other options were lost in the same way. A list of hosts now counts as it was at the call, also when it has a `toJSON()`, is a Proxy, or changes afterwards. The `evaluate` options of `createExecutor()` in `ai-evaluate/codemode` are read in the same way.

`ai-evaluate/node` checks all options before it sends them to the sandbox. A function as `timeout` or `limits` is now an error there too; it was dropped, and the default counted.
