---
'@graphdl/core': minor
'ai-database': minor
'ai-evaluate': minor
'ai-functions': minor
'ai-props': minor
'ai-workflows': minor
'autonomous-agents': minor
'business-as-code': minor
'digital-objects': minor
'digital-tasks': minor
'digital-tools': minor
'digital-workers': minor
'human-in-the-loop': minor
---

Security: long texts of an unusual form no longer keep the processor busy for seconds or minutes. The time now grows with the length of the text. This is about web pages read by the web tools, MDX, scripts for `evaluate()`, code for a REPL session, file lists of S3, mermaid labels, field definitions, Markdown tasks, objectives, templates, answers of a model, records that `$context` names, and texts in which `ContextSanitizer` hides email addresses. The results do not change, except that `list()` of the S3 provider now also has a file with a line break in its name.

One case is left: `renderMDXWithProps()`, `streamMDXWithProps()` and the function that `compileMDX()` gives read the text once for each different component name and each frontmatter field in it. A text of 200,000 characters with thousands of different names still takes seconds, so limit the length of MDX that you do not trust.
