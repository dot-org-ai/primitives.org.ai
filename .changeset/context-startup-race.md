---
'ai-functions': patch
---

`withContext()` keeps its settings across `await` in two cases where it lost them. The code after the first `await` then used the default model and provider. It never used the settings of another call.

- Node: calls that ran while the module was still loading `AsyncLocalStorage` in the background.
- Cloudflare Workers with `nodejs_compat` or `nodejs_als`, where the runtime does not report a Node version. This affected every call.

Settings are still lost after the first `await` where there is no `AsyncLocalStorage`: in browsers, and in Workers without either flag. Node before 20.16, and 22.0 to 22.2, still load it in the background, so calls made while the module loads can lose them too.
