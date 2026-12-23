---
'digital-tools': minor
---

**Breaking:** `getReport()` of the Mixpanel provider has one row for each combination of segments if the report has breakdowns, with a column for each breakdown and each date. `query.dimensions` names the breakdowns. Before, a row had nested objects in place of counts, and `totals` was empty.

**Breaking:** With a breakdown by a property named `metric`, the segment is in the column `properties.metric`, also in `runQuery()`. It replaced the name of the event in `metric`.

A row of Mixpanel with the sum of all segments, `$overall`, counts in `totals` only if there are no other segments.
