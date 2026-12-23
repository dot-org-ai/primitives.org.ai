---
"language-models": minor
---

`pnpm fetch-models` reads native model IDs from OpenRouter's current catalog address, because the old one returns 404. It stops and changes nothing if it cannot read them, or if a model would lose its native ID. It no longer takes the ID of a variant such as `:extended` for the standard model, or a native ID that belongs to a model with another price. The model data is unchanged.
