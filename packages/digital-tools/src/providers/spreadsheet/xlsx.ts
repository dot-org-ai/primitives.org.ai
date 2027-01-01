/**
 * XLSX Spreadsheet Provider
 *
 * Concrete implementation of SpreadsheetProvider that keeps workbooks in memory.
 * It does not read or write .xlsx, .xls or .csv files.
 *
 * @packageDocumentation
 */

import type {
  SpreadsheetProvider,
  ProviderConfig,
  ProviderHealth,
  ProviderInfo,
  SpreadsheetData,
  SheetData,
  CellValue,
  CreateSpreadsheetOptions,
  SpreadsheetListOptions,
  AddSheetOptions,
  UpdateResult,
  AppendResult,
  PaginatedResult,
} from '../types.js'
import { defineProvider } from '../registry.js'
import { refuseOptions } from '../refuse-options.js'

/**
 * XLSX provider info
 */
export const xlsxInfo: ProviderInfo = {
  id: 'spreadsheet.xlsx',
  name: 'XLSX (in-memory)',
  description: 'In-memory workbooks with sheets and cell ranges, without file import or export',
  category: 'spreadsheet',
  requiredConfig: [],
}

// In-memory storage for spreadsheets
const spreadsheets = new Map<string, WorkbookData>()

interface WorkbookData {
  id: string
  name: string
  sheets: Map<string, SheetContent>
  createdAt: Date
  modifiedAt: Date
}

interface SheetContent {
  name: string
  index: number
  data: CellValue[][]
  frozenRows?: number
  frozenColumns?: number
}

/**
 * Throws for a name that Excel would refuse. For Excel, `Data` and `data` are the same name.
 *
 * @param others - The names of the other sheets
 * @see https://support.microsoft.com/en-us/office/rename-a-worksheet-3f1f7148-ee83-404d-8ef0-9ff99fbad1f9
 */
function checkSheetName(name: string, others: Iterable<string>): void {
  const same = [...others].find((other) => other.toLowerCase() === name.toLowerCase())
  if (same !== undefined) throw new Error(`Sheet ${same} already exists, so nothing was done.`)
  if (!name || name.length > 31 || /[[\]:*?/\\]|^'|'$|^history$/i.test(name)) {
    throw new Error(
      `Excel does not allow the sheet name "${name}", so nothing was done. A name has 1 to 31 characters, ` +
        "none of []:*?/\\ and no ' at its start or end, and is not History."
    )
  }
}

/** Puts the sheets in the order of their numbers */
function setSheets(workbook: WorkbookData, sheets: SheetContent[]): void {
  sheets.sort((a, b) => a.index - b.index)
  workbook.sheets = new Map(sheets.map((sheet) => [sheet.name, sheet]))
  workbook.modifiedAt = new Date()
}

/**
 * Create XLSX spreadsheet provider
 */
export function createXlsxProvider(_config: ProviderConfig): SpreadsheetProvider {
  function generateId(): string {
    return `xlsx_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  }

  function parseRange(range: string): {
    sheet?: string
    startRow: number
    startCol: number
    endRow: number
    endCol: number
    hasEnd: boolean
  } {
    // Parse A1 notation like "Sheet1!A1:C10" or just "A1:C10"
    let sheetName: string | undefined
    let cellRange = range

    // The name of a sheet can have a ! too
    const mark = range.lastIndexOf('!')
    if (mark !== -1) {
      sheetName = range.slice(0, mark)
      // Excel writes 'it''s'!A1 for the sheet it's
      if (/^'.*'$/s.test(sheetName)) sheetName = sheetName.slice(1, -1).replaceAll("''", "'")
      if (!sheetName) throw new Error(`Invalid range without the name of a sheet: ${range}`)
      cellRange = range.slice(mark + 1)
    }

    const [start, end] = cellRange.split(':')
    const startCell = parseCell(start!)
    const endCell = end ? parseCell(end) : startCell

    return {
      ...(sheetName !== undefined && { sheet: sheetName }),
      // For Excel, B2:A1 is A1:B2
      startRow: Math.min(startCell.row, endCell.row),
      startCol: Math.min(startCell.col, endCell.col),
      endRow: Math.max(startCell.row, endCell.row),
      endCol: Math.max(startCell.col, endCell.col),
      hasEnd: end !== undefined,
    }
  }

  /** Where a write goes. Throws before anything is written. */
  function writeTarget(spreadsheetId: string, range: string, values: CellValue[][]) {
    const workbook = spreadsheets.get(spreadsheetId)
    if (!workbook) {
      throw new Error(`Spreadsheet ${spreadsheetId} not found`)
    }

    const parsed = parseRange(range)
    // Get sheet (default to first sheet)
    const sheet = parsed.sheet
      ? workbook.sheets.get(parsed.sheet)
      : Array.from(workbook.sheets.values())[0]
    if (!sheet) {
      throw new Error(`Sheet not found`)
    }

    const rows = parsed.endRow - parsed.startRow + 1
    const columns = parsed.endCol - parsed.startCol + 1
    if (parsed.hasEnd && (values.length > rows || values.some((row) => row.length > columns))) {
      throw new Error(`The values do not fit into ${range}, so nothing was written.`)
    }
    return { ...parsed, workbook, sheet, sheetName: parsed.sheet }
  }

  function parseCell(cell: string): { row: number; col: number } {
    const match = cell.match(/^\$?([A-Z]+)\$?(0*[1-9]\d*)$/i)
    if (!match) {
      throw new Error(`Invalid cell reference: ${cell}`)
    }

    const colStr = match[1]!.toUpperCase()
    const row = parseInt(match[2]!, 10)

    // Convert column letters to number (A=1, B=2, ..., Z=26, AA=27, etc.)
    let col = 0
    for (let i = 0; i < colStr.length; i++) {
      col = col * 26 + (colStr.charCodeAt(i) - 64)
    }

    return { row, col }
  }

  function colToLetter(col: number): string {
    let letter = ''
    while (col > 0) {
      const remainder = (col - 1) % 26
      letter = String.fromCharCode(65 + remainder) + letter
      col = Math.floor((col - 1) / 26)
    }
    return letter
  }

  // Workbooks live in memory. Reading and writing files is not implemented, so the
  // optional import and export operations are absent.
  return {
    info: xlsxInfo,

    async initialize(_cfg: ProviderConfig): Promise<void> {
      // No configuration needed
    },

    async healthCheck(): Promise<ProviderHealth> {
      return {
        healthy: true,
        latencyMs: 0,
        message: 'XLSX provider ready (in-memory)',
        checkedAt: new Date(),
      }
    },

    async dispose(): Promise<void> {
      // Clear in-memory storage if needed
    },

    async create(name: string, options?: CreateSpreadsheetOptions): Promise<SpreadsheetData> {
      refuseOptions('xlsx.create', options, ['locale', 'timeZone'])
      const id = generateId()
      const now = new Date()

      const workbook: WorkbookData = {
        id,
        name,
        sheets: new Map(),
        createdAt: now,
        modifiedAt: now,
      }

      // Create default sheet or sheets from options
      const sheetNames = options?.sheets?.map((s) => s.name) || ['Sheet1']
      sheetNames.forEach((sheetName, index) => {
        checkSheetName(sheetName, workbook.sheets.keys())
        workbook.sheets.set(sheetName, {
          name: sheetName,
          index,
          data: [],
        })
      })

      spreadsheets.set(id, workbook)

      return {
        id,
        name,
        sheets: Array.from(workbook.sheets.values()).map((s) => ({
          id: s.name,
          name: s.name,
          index: s.index,
          rowCount: s.data.length,
          columnCount: s.data[0]?.length || 0,
        })),
        createdAt: now,
        modifiedAt: now,
      }
    },

    async get(spreadsheetId: string): Promise<SpreadsheetData | null> {
      const workbook = spreadsheets.get(spreadsheetId)
      if (!workbook) return null

      return {
        id: workbook.id,
        name: workbook.name,
        sheets: Array.from(workbook.sheets.values()).map((s) => ({
          id: s.name,
          name: s.name,
          index: s.index,
          rowCount: s.data.length,
          columnCount: s.data[0]?.length || 0,
        })),
        createdAt: workbook.createdAt,
        modifiedAt: workbook.modifiedAt,
      }
    },

    async list(options?: SpreadsheetListOptions): Promise<PaginatedResult<SpreadsheetData>> {
      refuseOptions('xlsx.list', options, ['cursor'])
      let items = Array.from(spreadsheets.values()).map((wb) => ({
        id: wb.id,
        name: wb.name,
        sheets: Array.from(wb.sheets.values()).map((s) => ({
          id: s.name,
          name: s.name,
          index: s.index,
        })),
        createdAt: wb.createdAt,
        modifiedAt: wb.modifiedAt,
      }))

      if (options?.query) {
        const q = options.query.toLowerCase()
        items = items.filter((i) => i.name.toLowerCase().includes(q))
      }

      const offset = options?.offset || 0
      const limit = options?.limit || 100

      return {
        items: items.slice(offset, offset + limit),
        total: items.length,
        hasMore: offset + limit < items.length,
      }
    },

    async delete(spreadsheetId: string): Promise<boolean> {
      return spreadsheets.delete(spreadsheetId)
    },

    async getSheet(spreadsheetId: string, sheetId: string | number): Promise<SheetData | null> {
      const workbook = spreadsheets.get(spreadsheetId)
      if (!workbook) return null

      let sheet: SheetContent | undefined

      if (typeof sheetId === 'number') {
        sheet = Array.from(workbook.sheets.values()).find((s) => s.index === sheetId)
      } else {
        sheet = workbook.sheets.get(sheetId)
      }

      if (!sheet) return null

      return {
        id: sheet.name,
        name: sheet.name,
        index: sheet.index,
        rowCount: sheet.data.length,
        columnCount: sheet.data[0]?.length || 0,
        data: sheet.data,
        ...(sheet.frozenRows !== undefined && { frozenRows: sheet.frozenRows }),
        ...(sheet.frozenColumns !== undefined && { frozenColumns: sheet.frozenColumns }),
      }
    },

    async addSheet(
      spreadsheetId: string,
      name: string,
      options?: AddSheetOptions
    ): Promise<SheetData> {
      refuseOptions('xlsx.addSheet', options, ['rowCount', 'columnCount'])
      const workbook = spreadsheets.get(spreadsheetId)
      if (!workbook) {
        throw new Error(`Spreadsheet ${spreadsheetId} not found`)
      }

      checkSheetName(name, workbook.sheets.keys())
      if (
        options?.index !== undefined &&
        !(Number.isInteger(options.index) && options.index >= 0)
      ) {
        throw new Error(
          `The index of a sheet is a whole number from 0, not ${options.index}, so nothing was done.`
        )
      }

      const sheets = [...workbook.sheets.values()]
      const index = options?.index ?? Math.max(-1, ...sheets.map((other) => other.index)) + 1
      // The sheets from there on move, or two would have the same number
      if (sheets.some((other) => other.index === index)) {
        for (const other of sheets) if (other.index >= index) other.index++
      }

      const sheet: SheetContent = {
        name,
        index,
        data: [],
      }

      setSheets(workbook, [...sheets, sheet])

      return {
        id: name,
        name,
        index,
        rowCount: 0,
        columnCount: 0,
      }
    },

    async deleteSheet(spreadsheetId: string, sheetId: string | number): Promise<boolean> {
      const workbook = spreadsheets.get(spreadsheetId)
      if (!workbook) return false

      let sheetName: string | undefined

      if (typeof sheetId === 'number') {
        const sheet = Array.from(workbook.sheets.values()).find((s) => s.index === sheetId)
        sheetName = sheet?.name
      } else {
        sheetName = sheetId
      }

      if (!sheetName) return false

      const deleted = workbook.sheets.delete(sheetName)
      if (deleted) {
        workbook.modifiedAt = new Date()
      }
      return deleted
    },

    async renameSheet(
      spreadsheetId: string,
      sheetId: string | number,
      name: string
    ): Promise<boolean> {
      const workbook = spreadsheets.get(spreadsheetId)
      if (!workbook) return false

      let oldName: string | undefined

      if (typeof sheetId === 'number') {
        const sheet = Array.from(workbook.sheets.values()).find((s) => s.index === sheetId)
        oldName = sheet?.name
      } else {
        oldName = sheetId
      }

      if (!oldName || !workbook.sheets.has(oldName)) return false

      const sheet = workbook.sheets.get(oldName)!
      checkSheetName(
        name,
        [...workbook.sheets.keys()].filter((other) => other !== oldName)
      )
      sheet.name = name
      setSheets(workbook, [...workbook.sheets.values()])

      return true
    },

    async readRange(spreadsheetId: string, range: string): Promise<CellValue[][]> {
      const workbook = spreadsheets.get(spreadsheetId)
      if (!workbook) {
        throw new Error(`Spreadsheet ${spreadsheetId} not found`)
      }

      const { sheet: sheetName, startRow, startCol, endRow, endCol } = parseRange(range)

      // Get sheet (default to first sheet)
      const sheet = sheetName
        ? workbook.sheets.get(sheetName)
        : Array.from(workbook.sheets.values())[0]

      if (!sheet) {
        throw new Error(`Sheet not found`)
      }

      const result: CellValue[][] = []

      for (let row = startRow; row <= endRow; row++) {
        const rowData: CellValue[] = []
        for (let col = startCol; col <= endCol; col++) {
          const value = sheet.data[row - 1]?.[col - 1] ?? null
          rowData.push(value)
        }
        result.push(rowData)
      }

      return result
    },

    async writeRange(
      spreadsheetId: string,
      range: string,
      values: CellValue[][]
    ): Promise<UpdateResult> {
      const { workbook, sheet, sheetName, startRow, startCol } = writeTarget(
        spreadsheetId,
        range,
        values
      )
      let updatedCells = 0

      values.forEach((rowValues, rowOffset) => {
        const row = startRow + rowOffset - 1
        if (!sheet.data[row]) {
          sheet.data[row] = []
        }

        rowValues.forEach((value, colOffset) => {
          const col = startCol + colOffset - 1
          sheet.data[row]![col] = value
          updatedCells++
        })
      })

      workbook.modifiedAt = new Date()

      const endRow = startRow + values.length - 1
      const endCol = startCol + (values[0]?.length || 0) - 1

      return {
        updatedRange: `${sheetName || sheet.name}!${colToLetter(startCol)}${startRow}:${colToLetter(
          endCol
        )}${endRow}`,
        updatedRows: values.length,
        updatedColumns: values[0]?.length || 0,
        updatedCells,
      }
    },

    async appendRows(
      spreadsheetId: string,
      range: string,
      values: CellValue[][]
    ): Promise<AppendResult> {
      const workbook = spreadsheets.get(spreadsheetId)
      if (!workbook) {
        throw new Error(`Spreadsheet ${spreadsheetId} not found`)
      }

      const { sheet: sheetName, startCol } = parseRange(range)

      const sheet = sheetName
        ? workbook.sheets.get(sheetName)
        : Array.from(workbook.sheets.values())[0]

      if (!sheet) {
        throw new Error(`Sheet not found`)
      }

      const startRow = sheet.data.length + 1

      values.forEach((rowValues, rowOffset) => {
        const row = startRow + rowOffset - 1
        if (!sheet.data[row]) {
          sheet.data[row] = []
        }

        rowValues.forEach((value, colOffset) => {
          const col = startCol + colOffset - 1
          sheet.data[row]![col] = value
        })
      })

      workbook.modifiedAt = new Date()

      const endRow = startRow + values.length - 1
      const endCol = startCol + (values[0]?.length || 0) - 1

      return {
        spreadsheetId,
        updatedRange: `${sheetName || sheet.name}!${colToLetter(startCol)}${startRow}:${colToLetter(
          endCol
        )}${endRow}`,
        updatedRows: values.length,
      }
    },

    async clearRange(spreadsheetId: string, range: string): Promise<boolean> {
      const workbook = spreadsheets.get(spreadsheetId)
      if (!workbook) return false

      const { sheet: sheetName, startRow, startCol, endRow, endCol } = parseRange(range)

      const sheet = sheetName
        ? workbook.sheets.get(sheetName)
        : Array.from(workbook.sheets.values())[0]

      if (!sheet) return false

      for (let row = startRow; row <= endRow; row++) {
        if (sheet.data[row - 1]) {
          for (let col = startCol; col <= endCol; col++) {
            sheet.data[row - 1]![col - 1] = null
          }
        }
      }

      workbook.modifiedAt = new Date()
      return true
    },

    async batchRead(spreadsheetId: string, ranges: string[]): Promise<Map<string, CellValue[][]>> {
      const result = new Map<string, CellValue[][]>()

      for (const range of ranges) {
        const data = await this.readRange(spreadsheetId, range)
        result.set(range, data)
      }

      return result
    },

    async batchWrite(
      spreadsheetId: string,
      data: Array<{ range: string; values: CellValue[][] }>
    ): Promise<UpdateResult> {
      let totalCells = 0
      let totalRows = 0
      let totalCols = 0

      // An error in a later range must not leave the earlier ones written
      for (const { range, values } of data) writeTarget(spreadsheetId, range, values)
      for (const { range, values } of data) {
        const result = await this.writeRange(spreadsheetId, range, values)
        totalCells += result.updatedCells
        totalRows += result.updatedRows
        totalCols = Math.max(totalCols, result.updatedColumns)
      }

      return {
        updatedRange: 'batch',
        updatedRows: totalRows,
        updatedColumns: totalCols,
        updatedCells: totalCells,
      }
    },
  }
}

/**
 * XLSX provider definition
 */
export const xlsxProvider = defineProvider(xlsxInfo, async (config) => createXlsxProvider(config))
