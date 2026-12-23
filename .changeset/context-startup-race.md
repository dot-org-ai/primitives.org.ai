---
'ai-functions': patch
---

`withContext()` keeps its settings across `await` in two cases where it lost them. The code after the first `await` then used the default model and provider. It never used the settings of another call.

- Node: calls that ran while the module was still loading `AsyncLocalStorage` in the background.
- Cloudflare Workers with `nodejs_compat`, where the runtime does not report a Node version. This affected every call.

In Workers, the package needs `nodejs_compat`. With `nodejs_als` alone, it does not load. Settings are still lost after the first `await` in browsers, which have no `AsyncLocalStorage`. Node before 20.16, and 22.0 to 22.2, still load it in the background, so calls made while the module loads can lose them too.
