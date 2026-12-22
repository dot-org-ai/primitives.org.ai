---
'business-as-code': patch
---

Fix wrong results in operations that are due to be replaced or retired:

- `calculateGrossMargin` and `calculateGrossProfit` treat a cost of 0 as known. A product that costs nothing now has a margin of 100, not 0. A missing or `null` cost still returns 0.
- `parseWaitDuration` reads decimals (`1.5 hours`), amounts in a row (`1h30m`), weeks, and long unit names in any case. It read `1.5 hours` as 5 hours and `1h30m` as 1 hour.
- `parseWaitDuration` now throws a `RangeError` for an amount with no unit or an unknown one. `2 months` used to be 2 minutes, and `30` used to be 0, which skips the wait. Text without a number still returns 0.
- `parseDeliveryTimeToDays` reads decimals, so `1.5 weeks` is 10.5 days.
- `estimateCompletionDate` adds part of a day. A delivery time of `8 hours` used to add nothing.
- `formatValue` shows `€` for EUR and `£` for GBP. It showed `$` for both.
