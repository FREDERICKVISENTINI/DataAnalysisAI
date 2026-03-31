import type { ParsedDataset } from './csv'
import { parseNumberCell, tryParseDateForChart } from './parseCell'

export type XSortMode = 'date' | 'number' | 'string'

export interface ChartRow {
  xLabel: string
  y: number
}

export const MAX_AXIS_VARIABLES = 8

/** First dataset column not already in `used`. */
export function firstAvailableColumn(
  dataset: ParsedDataset,
  used: Set<string>,
): string | null {
  for (const c of dataset.columns) {
    if (!used.has(c)) return c
  }
  return null
}

/** Sensible defaults from dataset summary heuristics. */
export function defaultChartAxes(dataset: ParsedDataset): {
  x: string[]
  y: string[]
} | null {
  const { columns, summary } = dataset
  if (columns.length < 2) return null

  const y =
    summary.candidateMeasures[0] ??
    summary.columns.find((c) => c.kind === 'numeric')?.name ??
    columns[0]!

  const x =
    summary.candidateTimeColumns.find((c) => c !== y) ??
    columns.find((c) => c !== y) ??
    summary.candidateTimeColumns[0] ??
    columns[0]!

  if (x === y) {
    const alt = columns.find((c) => c !== y)
    if (!alt) return null
    return { x: [alt], y: [y] }
  }

  return { x: [x], y: [y] }
}

function detectXSortMode(
  rows: Record<string, string>[],
  xCol: string,
  sample = 48,
): XSortMode {
  let dates = 0
  let nums = 0
  let n = 0
  const lim = Math.min(sample, rows.length)
  for (let i = 0; i < lim; i++) {
    const s = String(rows[i]![xCol] ?? '').trim()
    if (!s) continue
    n++
    if (tryParseDateForChart(s) != null) dates++
    else if (parseNumberCell(s) != null) nums++
  }
  if (n === 0) return 'string'
  if (dates / n >= 0.5) return 'date'
  if (nums / n >= 0.5) return 'number'
  return 'string'
}

export interface BuildChartSeriesResult {
  data: ChartRow[]
  skippedY: number
  skippedX: number
  xSortMode: XSortMode
}

/** Single Y series (backward compatible). */
export function buildChartSeries(
  dataset: ParsedDataset,
  xCol: string,
  yCol: string,
): BuildChartSeriesResult {
  const m = buildChartSeriesMulti(dataset, [xCol], [yCol])
  if (m.error) {
    return {
      data: [],
      skippedY: m.skippedRows,
      skippedX: 0,
      xSortMode: m.xSortMode,
    }
  }
  return {
    data: m.data.map((row) => ({
      xLabel: String(row.xLabel),
      y: Number(row[m.seriesKeys[0]!]),
    })),
    skippedY: m.skippedRows,
    skippedX: 0,
    xSortMode: m.xSortMode,
  }
}

export interface MultiChartRow extends Record<string, string | number> {
  xLabel: string
}

export interface BuildChartSeriesMultiResult {
  data: MultiChartRow[]
  skippedRows: number
  xSortMode: XSortMode
  seriesKeys: string[]
  error: string | null
}

/**
 * Multiple X columns: primary (first) drives sort; label joins all X values.
 * Multiple Y columns: one numeric series per column (`s0`, `s1`, …).
 */
export function buildChartSeriesMulti(
  dataset: ParsedDataset,
  xCols: string[],
  yCols: string[],
): BuildChartSeriesMultiResult {
  const empty = (msg: string | null): BuildChartSeriesMultiResult => ({
    data: [],
    skippedRows: 0,
    xSortMode: 'string',
    seriesKeys: [],
    error: msg,
  })

  if (xCols.length === 0 || yCols.length === 0) {
    return empty(null)
  }
  if (xCols.length > MAX_AXIS_VARIABLES || yCols.length > MAX_AXIS_VARIABLES) {
    return empty(`At most ${MAX_AXIS_VARIABLES} variables per axis`)
  }

  const xSet = new Set(xCols)
  if (xSet.size !== xCols.length) {
    return empty('Duplicate X variables')
  }
  const ySet = new Set(yCols)
  if (ySet.size !== yCols.length) {
    return empty('Duplicate Y variables')
  }
  for (const y of yCols) {
    if (xSet.has(y)) {
      return empty('X and Y cannot share the same column')
    }
  }

  const primaryX = xCols[0]!
  const rows = dataset.rows
  const xSortMode = detectXSortMode(rows, primaryX)
  const seriesKeys = yCols.map((_, i) => `s${i}`)

  type Acc = {
    xLabel: string
    sortNum: number
    sortStr: string
    ys: number[]
  }
  const acc: Acc[] = []
  let skippedRows = 0

  for (const row of rows) {
    const primaryRaw = String(row[primaryX] ?? '').trim()

    const ys: number[] = []
    let yBad = false
    for (const yc of yCols) {
      const v = parseNumberCell(row[yc] ?? '')
      if (v == null) {
        yBad = true
        break
      }
      ys.push(v)
    }
    if (yBad) {
      skippedRows++
      continue
    }

    const xLabel = xCols
      .map((c) => String(row[c] ?? '').trim() || '—')
      .join(' · ')

    let sortNum = 0
    const sortStr = primaryRaw

    if (xSortMode === 'date') {
      const t = tryParseDateForChart(primaryRaw)
      if (t == null) {
        skippedRows++
        continue
      }
      sortNum = t
    } else if (xSortMode === 'number') {
      const xn = parseNumberCell(primaryRaw)
      if (xn == null) {
        skippedRows++
        continue
      }
      sortNum = xn
    }

    acc.push({ xLabel, sortNum, sortStr, ys })
  }

  if (xSortMode === 'string') {
    acc.sort((a, b) =>
      a.sortStr.localeCompare(b.sortStr, undefined, { numeric: true }),
    )
  } else {
    acc.sort((a, b) => a.sortNum - b.sortNum)
  }

  const data: MultiChartRow[] = acc.map(({ xLabel, ys }) => {
    const o: MultiChartRow = { xLabel }
    ys.forEach((y, i) => {
      o[seriesKeys[i]!] = y
    })
    return o
  })

  return {
    data,
    skippedRows,
    xSortMode,
    seriesKeys,
    error: null,
  }
}

