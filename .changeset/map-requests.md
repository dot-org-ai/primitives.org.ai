---
'ai-functions': minor
---

**`await` in `.map()`:** `await`, `.then()`, `Promise.all()` and `resolve()` in the callback of `.map()` no longer ask the model twice. The answer that the callback asked for goes into the result. In a flex or batch run, such a request is not in the batch and costs the full price, so `.map()` warns once: return the promises instead. An error that the callback catches no longer fails the map.
