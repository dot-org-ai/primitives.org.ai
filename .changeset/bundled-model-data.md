---
"language-models": minor
---

Workers that bundle `language-models` now start. The package read its model list from a file
through `import.meta.url`, which is undefined in a bundled Worker, so the Workers of
`autonomous-agents`, `ai-providers` and `ai-props` failed at startup. The list is now an
ordinary module that Node.js, bundlers and Workers can import. No host needs to change anything.

`data/models.json` and `dist/data/` are gone from the package. Use `list()` instead; neither was
an export.
