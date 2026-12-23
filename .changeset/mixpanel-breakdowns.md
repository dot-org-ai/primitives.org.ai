---
'digital-tools': minor
---

`getReport()` of the Mixpanel provider has one row for each combination of segments if the report has breakdowns, with a column for each breakdown and each date. `query.dimensions` names the breakdowns. Before, a row had nested objects in place of counts, and `totals` was empty. A row of Mixpanel with the sum of all segments, `$overall`, does not count in `totals` again.
