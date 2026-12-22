---
'business-as-code': patch
---

Fix wrong results in operations that are due to be replaced or retired:

- `calculateGrossMargin` and `calculateGrossProfit` treat a cost of 0 as known. A product that costs nothing now has a margin of 100, not 0.
- `parseWaitDuration` reads decimals, so `1.5 hours` is 90 minutes. A unit it does not know, such as `months`, returns 0. It read `2 months` as 2 minutes.
- `parseDeliveryTimeToDays` reads decimals, so `1.5 weeks` is 10.5 days.
- `estimateCompletionDate` adds part of a day. A delivery time of `8 hours` used to add nothing.
- `formatValue` shows `€` for EUR and `£` for GBP. It showed `$` for both.
