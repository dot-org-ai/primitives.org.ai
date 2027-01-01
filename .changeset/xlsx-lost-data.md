---
'digital-tools': minor
---

The in-memory `xlsx` provider no longer loses data without an error.

- **Breaking:** `renameSheet()` throws if another sheet has the new name. It replaced that sheet.
- **Breaking:** `create()`, `addSheet()` and `renameSheet()` throw for a sheet name that Excel refuses: an empty one, one with more than 31 characters, with one of `[]:*?/\` or with `'` at its start or end, and `History`. For Excel, `Data` and `data` are the same name, so a workbook cannot have both. If `create()` got a name twice, it made one sheet.
- **Breaking:** `writeRange()` and `batchWrite()` throw if the values do not fit into a range with an end, such as `A1:B2`. They wrote over the cells beside it. A range with only a start, such as `A1`, still takes values of any size.
- `batchWrite()` checks all ranges before it writes. An error in a later range left the earlier ones written.
- **Breaking:** With an `index` that is taken, the sheets from there on move by one. A range without a sheet name means the first sheet, which can now be the new one. An `index` that is not a whole number from 0 throws.
- No two sheets of a workbook have the same number. After a deletion, a new sheet could have the number of another one, and `deleteSheet()` with that number deleted the wrong sheet.
- A renamed sheet keeps its place. It moved to the end, so a range without a sheet name meant another sheet.
- A cell in row 0 throws. A write to it was lost.
- A range can name a sheet with `!` in its name, and one with `'` as Excel writes it: `'it''s'!A1`.
- **Breaking:** A range such as `!A1`, with an empty name, throws. It meant the first sheet.
- **Breaking:** `B2:A1` is the range `A1:B2`, as in Excel. A write or an append started at column B, a read gave nothing and `clearRange()` did nothing. `a1:b2` and `$A$1:$B$2` work too; they threw.
