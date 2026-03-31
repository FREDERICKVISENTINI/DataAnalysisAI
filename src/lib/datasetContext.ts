import type { ParsedDataset } from './csv'

export interface ColumnInfo {
  name: string
  kind: string
  nullableRate: number
  distinctRate: number
}

export interface NumericSummary {
  column: string
  nonNullCount: number
  missing: number
  mean: number
  median: number
  p25: number
  p75: number
  std: number
  min: number
  max: number
}

export interface CategoricalTop {
  column: string
  missing: number
  topValues: { value: string; count: number }[]
}

export interface TimeColumnInfo {
  column: string
  minTs: string
  maxTs: string
  spanDays: number
}

/**
 * Compact, schema-stable snapshot sent to the LLM.
 * Includes dimensional hints (entity keys, time axes, measures, funnels)
 * so the model can reason about grain and aggregation without guessing.
 */
export interface DatasetContextPayload {
  rowCount: number
  columns: ColumnInfo[]
  candidateEntityKeys: string[]
  candidateTimeColumns: string[]
  candidateMeasures: string[]
  candidateFunnels: string[]
  missingByColumn: Record<string, { count: number; rate: number }>
  numericSummaries: NumericSummary[]
  categoricalTopValues: CategoricalTop[]
  timeColumns: TimeColumnInfo[]
  sampleRows: Record<string, string>[]
}

const SAMPLE_ROWS = 6

function isMissing(raw: string): boolean {
  return String(raw ?? '').trim() === ''
}

export function buildDatasetContext(dataset: ParsedDataset): DatasetContextPayload {
  const { columns, rows, rowCount, summary } = dataset
  const n = rowCount

  // Missing counts — still computed from raw rows so it's exact
  const missingByColumn: DatasetContextPayload['missingByColumn'] = {}
  for (const col of columns) {
    let miss = 0
    for (const row of rows) {
      if (isMissing(row[col] ?? '')) miss++
    }
    missingByColumn[col] = { count: miss, rate: n > 0 ? miss / n : 0 }
  }

  // Columns: use the richer ColumnProfile from the summary
  const columnInfos: ColumnInfo[] = summary.columns.map((p) => ({
    name: p.name,
    kind: p.kind,
    nullableRate: p.nullableRate,
    distinctRate: p.distinctRate,
  }))

  // Numeric summaries: sourced from pre-computed profile stats
  const numericSummaries: NumericSummary[] = []
  for (const profile of summary.columns) {
    if (profile.kind !== 'numeric' || !profile.numericStats) continue
    const { min, max, mean, p25, p50, p75, std } = profile.numericStats
    let nonNullCount = 0
    let missing = 0
    for (const row of rows) {
      if (isMissing(row[profile.name] ?? '')) missing++
      else nonNullCount++
    }
    numericSummaries.push({
      column: profile.name,
      nonNullCount,
      missing,
      mean,
      median: p50,
      p25,
      p75,
      std,
      min,
      max,
    })
  }

  // Categorical tops: sourced from profile
  const categoricalTopValues: CategoricalTop[] = []
  for (const profile of summary.columns) {
    if (
      profile.kind === 'numeric' ||
      profile.kind === 'id' ||
      profile.kind === 'time' ||
      !profile.topCategories
    )
      continue
    let missing = 0
    for (const row of rows) {
      if (isMissing(row[profile.name] ?? '')) missing++
    }
    categoricalTopValues.push({
      column: profile.name,
      missing,
      topValues: profile.topCategories,
    })
  }

  // Time column ranges from profile
  const timeColumns: TimeColumnInfo[] = summary.columns
    .filter((p) => p.kind === 'time' && p.timeStats)
    .map((p) => ({
      column: p.name,
      minTs: p.timeStats!.minTs,
      maxTs: p.timeStats!.maxTs,
      spanDays: p.timeStats!.spanDays,
    }))

  const sampleRows = rows.slice(0, SAMPLE_ROWS).map((row) => {
    const out: Record<string, string> = {}
    for (const c of columns) out[c] = row[c] ?? ''
    return out
  })

  return {
    rowCount: n,
    columns: columnInfos,
    candidateEntityKeys: summary.candidateEntityKeys,
    candidateTimeColumns: summary.candidateTimeColumns,
    candidateMeasures: summary.candidateMeasures,
    candidateFunnels: summary.candidateFunnels,
    missingByColumn,
    numericSummaries,
    categoricalTopValues,
    timeColumns,
    sampleRows,
  }
}
