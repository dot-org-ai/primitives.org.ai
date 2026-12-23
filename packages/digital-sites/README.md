# digital-sites

**A site as code** — the framework primitive for a website expressed as a
composable, type-checked artifact rather than a hand-authored deployment. Seeded
from startup-builder's `site-hono-jsx` + `ui-primitives`, `digital-sites` is a
G4 primitive: brand + offer mint a startup, and the startup's public surface is
one of these. It is the shape a generated Startup renders _through_, not a bag of
files.

## Status — type-only stub (0.1.0), not on npm yet

This is a **type-only placeholder**, not published to npm yet. ADR 0001's fixation
gate applies: everything stays `0.x` until **≥2 real external binders prove the
shape**. Nothing here is entrenched — the exported types are a marker for the
eventual surface, not a committed contract.

The name `digital-sites` is therefore not reserved. To publish the package, remove it
from `EXCLUDED_PACKAGES` in `scripts/packages.ts`.

There is **no implementation** yet. Do not depend on the type shapes; they will
change without a major bump while the package is `0.x`.

## Thesis (from the constitution, annex STRAWMAN-v2)

> Framework primitives (each one module, schema + logic together): `storybrand`,
> `lean-canvas`, `positioning`, `pricing`, `hypothesis-evidence`, **`digital-sites`
> (a site as code — seeded from startup-builder's site-hono-jsx + ui-primitives)**.

See `org.ai` ADR 0001 — the four-register constitution.
