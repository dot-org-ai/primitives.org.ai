---
"ai-evaluate": minor
---

The esm.sh fallback for `dependencies` fetches from esm.sh and its subdomains only. A package could make the host fetch any other URL, through a redirect or a re-export.

- **Versions:** a version in `dependencies` or `imports` may be a version, a range or a tag. One with `/`, `?`, `#` or similar characters is refused, because it selected another file.
- **Syntax errors:** a mistake in your own `script`, `module` or `tests` is reported as a `SyntaxError` when they use packages. The packages are no longer fetched from esm.sh first.
