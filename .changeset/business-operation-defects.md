---
'business-as-code': patch
---

Fix five operations that returned wrong results:

- `aggregateTimeSeries` gives quarterly buckets a real timestamp, the first day of the quarter. It was an `Invalid Date`.
- `calculateLTVMetric` accepts either `churnRate`, a monthly fraction (`0.05` is 5%), or `customerChurnRate`, the percentage that `calculateChurnMetrics` returns (`5` is 5%). `churnRate` already meant a fraction, so existing results do not change. Passing neither or both now throws a `TypeError`. The returned `churnRate` is always a fraction.
- `findManager` also searches teams that belong to no department.
- `findRoleForTask` checks a rule's `requiredLevel`, `requiredSkills` and `requiredPermissions` against the new `level` and `permissions` context fields and the existing `skills` field.
- `Business` leaves `foundedAt` out when you do not give one. It used today's date.

`CalculatedMetrics.ltv` now divides by the defined measure `customerChurnRate`. It named `churnRate`, which did not exist.

Compatibility:

- Code that reads `Business(...).foundedAt` without setting it now gets `undefined`.
- Code that passes `skills` to `findRoleForTask` can now get a later rule, or `undefined` when no rule fits. Calls without `skills` are unchanged.
- An executor that supplied its own `churnRate` for `CalculatedMetrics.ltv` must supply `customerChurnRate`, as a percentage.
