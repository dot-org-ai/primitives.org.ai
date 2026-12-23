---
'digital-objects': minor
---

`NS` stores the `frame`, `source` and `canonical` of a verb. Before, `getVerb()` lost them when the
object restarted, and `listVerbs()` never had them.

**Update the NS Worker first, then define your verbs again** if they have a frame, a source or the
canonical flag: what an earlier version did not store cannot be recovered. Existing objects get
three new columns when they start. You need no migration in your Wrangler configuration, and an
earlier version can still use the object, but does not keep these fields.

- The `/verbs` route accepts these fields, and `reverseAt` and `reverseIn`. It refuses wrong values.
  An NS of an earlier version drops them without an error.
- Snapshots, `exportJSONL()` and the WAL keep the whole verb. Before, a restore lost these fields
  and `reverseIn`.
- `defineVerb()` uses the `reverseAt` that you give. Before, it always derived one.
- `NS` leaves out the absent fields of nouns and verbs. Before, it gave `null`, and a restore through
  `NSClient` was then refused. Backups that hold `null` can be restored now.
