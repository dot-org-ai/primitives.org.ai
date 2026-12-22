# 0016. One Action status list, and homes for Change, Decision, Setting and AgentSession

**Status** Proposed, with an implementation in this repository.
**Requirement** [Issue 49](https://github.com/dot-org-ai/primitives.org.ai/issues/49), from
StartupsStudio/sb ADR-0031 (R12 to R14).

## Context

The Startup Builder API (api.sb) defines Change, Decision, Setting and AgentSession and asks this
repository to carry them. It also found that our Action statuses disagreed in four places. Two of
the disagreements were about meaning, not spelling:

- `content/action.mdx` had `approved` between `pending` and `executing`. Approval is permission.
  An approved Action may wait for hours before it runs.
- Nothing could say that an Action never ran because it was not allowed. Such an Action had to be
  `failed`, which reads as "it ran and broke", and can be retried.

## Decision

### Action status

`digital-objects/action-status` holds the one list. `digital-objects` owns the Action record, has no
workspace dependencies, and already sits below every package that needs the list.

| Status | Meaning |
|---|---|
| `pending` | Accepted, and nothing is executing |
| `active` | Executing now |
| `completed` | Ended with a result |
| `failed` | Ran and ended with an error |
| `cancelled` | Stopped before it finished |
| `refused` | Never ran, because a rule, a limit or an approver said no |

The first five are the words `digital-objects` and `ai-database` already store, so no stored row
changes. `refused` is new.

A status word sometimes carried more than a status. `normalizeActionStatus` reads every earlier word
and returns the rest beside the status, as `reason` or `approval`:

| Word | Used by | Reads as |
|---|---|---|
| `running` | `types/core` | `active` |
| `in_progress` | `ai-database/worker` and `ai-database/client` | `active` |
| `executing` | `content/action.mdx` | `active` |
| `approved` | `content/action.mdx` | `pending`, with `approval: 'approved'` |
| `Pending` | api.sb | `pending`, with its reason |
| `Pending` with the reason `Running` | api.sb | `active` |
| `Done`, `Failed`, `Canceled`, `Refused` | api.sb | `completed`, `failed`, `cancelled`, `refused` |
| `queued`, `retrying` | api.sb before 2026-09-25 | `pending`, with that reason |
| `done`, `canceled` | api.sb before 2026-09-25 | `completed`, `cancelled` |

The reasons for `pending` are api.sb's: `queued`, `retrying` and `awaiting-` a `worker`, `input`,
`source`, `action` or `time`. Its spellings, such as `AwaitingWorker`, are read too.

Three rules follow:

- **An unknown word throws.** Treating it as `pending` or `failed` would invent a meaning.
- **A query finds old rows.** SQL filters match every stored word that reads as the status.
- **A filter cannot widen.** Filtering by `approved` throws, because it would return every pending
  Action.

`types/core`, `ai-database` and `ai-workflows` now derive their types from this list. `types/` is not
a workspace package, so it imports the source file by path.

### Where the four live

| Primitive | Home | Why |
|---|---|---|
| Change | `business-as-code/changes` | The founder's lean, and no layering rule prevents it |
| Decision | `business-as-code/changes`, for the existing Noun | It explains a Change, and its Noun was already here |
| Setting | `business-as-code/settings` | The founder's lean, and no layering rule prevents it |
| AgentSession | `autonomous-agents/session` | It is one run of an Agent, which that package owns. It is runtime, not business |

Each package adds a subpath. `changes` and `settings` have no imports, so a Worker can use them
without loading the rest of the package.

### What they mean

**Change** proposes edits to Things and records the base Version of each. Its statuses are api.sb's:
`open`, `reviewing`, `merged` and `closed`. `decideChange` merges only when every base Version is
still current. Otherwise the Change goes back to `reviewing` and nothing is decided. api.sb merges
facts field by field. That needs its store, so a host does it by rebasing the edits first.

**Decision** is one Noun, extended rather than duplicated. Its records are frozen, and a later
Decision supersedes an earlier one. A revert is a new Change with a superseding Decision. Records use
the field names the Noun already had:

| api.sb | Here |
|---|---|
| `reason` | `rationale` |
| `by`, the decider | `decisionMaker` |
| `options` | `alternatives` |
| `choice` | `outcome`, which is `merged` or `refused` for a Change |

The Noun keeps its earlier statuses and actions, such as `propose` and `update`. They describe a
decision that has not been made yet.

**Setting** resolves in api.sb's order: a locked type default, the namespace's own value, the nearest
parent's, then the most specific type's default. Parents follow the operating tree. api.sb's
tombstones, which disable an inherited row, are still a sketch there and are left out.

**AgentSession** always has its full name. `session` alone stays reserved, as `CONTEXT.md` says. We
leave out api.sb's loop fields (`startup`, `step`, `batch` and the task counts), which describe its
scheduler. `minutes` follows from the two times.

## Consequences

- An exhaustive `switch` over Action status must handle `refused`.
- `ai-database/worker` returns `active` where its types said `in_progress`. It still accepts the old
  word.
- `GET /actions?status=` on a `digital-objects` namespace answers 400 for a word it does not know. It
  used to answer with an empty list.
- Stores can read `reason` and `approval` from an old status word, but have no columns for them.
  Storing them is a separate, additive change.

## Open

Whether to rename the statuses to api.sb's words (`Done` for `completed`, and `Pending` with the
reason `Running` for `active`). That would rewrite stored rows and every caller. The two lists
already convert without loss, so this ADR keeps the stored words.
