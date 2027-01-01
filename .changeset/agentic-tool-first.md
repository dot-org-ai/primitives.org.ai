---
'ai-functions': minor
---

**Breaking:** an `agentic` function runs the tool that the model asks for before it takes a result. The model has to fill in a result in every answer, also while it asks for a tool. That result was returned at once, so it could be made up and the tool never ran.

- **More calls of the model and of your tools:** functions that returned early now do their work. Check `maxIterations` and what your tools change.
- **The last call:** the model is told that it is the last. If it still asks for a tool, the function throws `Agent exceeded maximum iterations`, and that tool does not run. Before, it ran, but nobody read what it returned.
- **A tool that does not exist** no longer lets a result through. The model is told so, and how to finish. If the function has no tools, its result counts whatever name the model gives.
- **Spaces around the name of a tool** that the model gives do not matter, unless a tool has that very name.
