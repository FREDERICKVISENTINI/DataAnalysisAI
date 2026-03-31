import Papa from 'papaparse'

export type InferredKind =
  | 'id'
  | 'time'
  | 'numeric'
  | 'categorical'
  | 'boolean'
  | 'json'
  | 'text'
  | 'unknown'

/** Kept for components that still consume the legacy schema array. */
export type InferredType = 'string' | 'number' | 'boolean' | 'mixed'

export interface ColumnSchema {
  name: string
  type: InferredType
}

export interface ColumnProfile {
  name: string
  kind: InferredKind
  nullableRate: number
  distinctRate: number
  exampleValues: string[]
  numericStats?: {
    min: number
    max: number
    mean: number
    p25: number
    p50: number
    p75: number
    std: number
  }
  topCategories?: Array<{ value: string; count: number }>
  timeStats?: { minTs: string; maxTs: string; spanDays: number }
}

export interface DatasetSummary {
  rowCount: number
  columnCount: number
  columns: ColumnProfile[]
  candidateEntityKeys: string[]
  candidateTimeColumns: string[]
  candidateMeasures: string[]
  candidateFunnels: string[]
}

export interface ParsedDataset {
  columns: string[]
  rows: Record<string, string>[]
  schema: ColumnSchema[]
  summary: DatasetSummary
  rowCount: number
  previewRows: Record<string, string>[]
}

const PREVIEW_LIMIT = 12
const TOP_CATEGORIES = 8

// ---------------------------------------------------------------------------
// Kind inference
// ---------------------------------------------------------------------------

function parseRate(values: string[], fn: (s: string) => boolean): number {
  if (values.length === 0) return 0
  return values.filter(fn).length / values.length
}

const BOOL_SET = new Set(['true', 'false', '0', '1', 'yes', 'no'])
const isBool = (s: string) => BOOL_SET.has(s.toLowerCase())
const isInt = (s: string) => /^-?\d+$/.test(s.replace(/,/g, ''))
const isFloat = (s: string) =>
  /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s.replace(/,/g, ''))
const isISODate = (s: string) => /\d{4}/.test(s) && !isNaN(Date.parse(s))
const isJson = (s: string) => {
  try {
    JSON.parse(s)
    return true
  } catch {
    return false
  }
}

function inferBaseKind(nonNull: string[]): Exclude<InferredKind, 'id'> {
  if (nonNull.length === 0) return 'unknown'
  if (parseRate(nonNull, isBool) > 0.98) return 'boolean'
  if (parseRate(nonNull, isISODate) > 0.90) return 'time'
  if (parseRate(nonNull, isInt) > 0.98 || parseRate(nonNull, isFloat) > 0.98)
    return 'numeric'
  if (parseRate(nonNull, isJson) > 0.90) return 'json'
  const distinctRate = new Set(nonNull).size / nonNull.length
  if (distinctRate < 0.20) return 'categorical'
  return 'text'
}

// ---------------------------------------------------------------------------
// Numeric stats
// ---------------------------------------------------------------------------

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN
  const idx = (sorted.length - 1) * p
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  return lo === hi
    ? sorted[lo]!
    : sorted[lo]! * (hi - idx) + sorted[hi]! * (idx - lo)
}

function buildNumericStats(values: number[]) {
  if (values.length === 0) return undefined
  const sorted = [...values].sort((a, b) => a - b)
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const variance =
    values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length
  return {
    min: sorted[0]!,
    max: sorted[sorted.length - 1]!,
    mean,
    p25: quantile(sorted, 0.25),
    p50: quantile(sorted, 0.5),
    p75: quantile(sorted, 0.75),
    std: Math.sqrt(variance),
  }
}

// ---------------------------------------------------------------------------
// Column profile builder
// ---------------------------------------------------------------------------

function buildColumnProfile(name: string, rawValues: string[]): ColumnProfile {
  const nonNull = rawValues.filter(
    (v) => v !== '' && v.toLowerCase() !== 'null' && v.trim() !== '',
  )
  const nullableRate =
    rawValues.length > 0
      ? (rawValues.length - nonNull.length) / rawValues.length
      : 0
  const distinctCount = new Set(nonNull).size
  const distinctRate = nonNull.length > 0 ? distinctCount / nonNull.length : 0
  const kind = inferBaseKind(nonNull)
  const exampleValues = [...new Set(nonNull)].slice(0, 5)

  const profile: ColumnProfile = { name, kind, nullableRate, distinctRate, exampleValues }

  if (kind === 'numeric') {
    const nums = nonNull
      .map((v) => Number(v.replace(/,/g, '')))
      .filter((n) => Number.isFinite(n))
    profile.numericStats = buildNumericStats(nums)
  }

  if (kind === 'categorical' || kind === 'boolean' || kind === 'text') {
    const freq = new Map<string, number>()
    for (const v of nonNull) freq.set(v, (freq.get(v) ?? 0) + 1)
    profile.topCategories = [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, TOP_CATEGORIES)
      .map(([value, count]) => ({ value, count }))
  }

  if (kind === 'time') {
    const timestamps = nonNull
      .map((v) => new Date(v))
      .filter((d) => !isNaN(d.getTime()))
      .sort((a, b) => a.getTime() - b.getTime())
    if (timestamps.length >= 2) {
      const minTs = timestamps[0]!
      const maxTs = timestamps[timestamps.length - 1]!
      profile.timeStats = {
        minTs: minTs.toISOString(),
        maxTs: maxTs.toISOString(),
        spanDays: Math.round(
          (maxTs.getTime() - minTs.getTime()) / 86_400_000,
        ),
      }
    }
  }

  return profile
}

// ---------------------------------------------------------------------------
// Detection passes
// ---------------------------------------------------------------------------

function detectEntityKeys(profiles: ColumnProfile[]): string[] {
  return profiles
    .filter((c) => c.nullableRate < 0.02)
    .filter((c) => c.distinctRate > 0.95)
    .filter((c) => c.kind === 'text' || c.kind === 'numeric')
    .map((c) => c.name)
}

function detectTimeColumns(profiles: ColumnProfile[]): string[] {
  return profiles.filter((c) => c.kind === 'time').map((c) => c.name)
}

function detectMeasures(profiles: ColumnProfile[]): string[] {
  return profiles
    .filter((c) => c.kind === 'numeric')
    .filter((c) => c.distinctRate > 0.05)
    .map((c) => c.name)
}

function computeTransitions(
  rows: Record<string, string>[],
  col: string,
  entityKey: string | undefined,
  timeCol: string | undefined,
): Record<string, number> {
  if (!entityKey || !timeCol) return {}
  const groups = new Map<string, { t: number; v: string }[]>()
  for (const row of rows) {
    const entity = row[entityKey]
    const time = row[timeCol]
    const val = row[col]
    if (!entity || !time || !val) continue
    const ts = Date.parse(time)
    if (isNaN(ts)) continue
    const bucket = groups.get(entity) ?? []
    bucket.push({ t: ts, v: String(val).trim() })
    groups.set(entity, bucket)
  }
  const transitions: Record<string, number> = {}
  for (const events of groups.values()) {
    events.sort((a, b) => a.t - b.t)
    for (let i = 0; i < events.length - 1; i++) {
      const key = `${events[i]!.v}->${events[i + 1]!.v}`
      transitions[key] = (transitions[key] ?? 0) + 1
    }
  }
  return transitions
}

function detectFunnels(
  profiles: ColumnProfile[],
  rows: Record<string, string>[],
  entityKey: string | undefined,
  timeCol: string | undefined,
): string[] {
  return profiles
    .filter((c) => c.kind === 'categorical')
    .filter(
      (c) =>
        (c.topCategories?.length ?? 0) >= 3 &&
        (c.topCategories?.length ?? 0) <= 20,
    )
    .filter((c) => {
      const transitions = computeTransitions(rows, c.name, entityKey, timeCol)
      const strongEdges = Object.values(transitions).filter((n) => n >= 3).length
      return strongEdges >= 2
    })
    .map((c) => c.name)
}

// ---------------------------------------------------------------------------
// Dataset summary
// ---------------------------------------------------------------------------

export function buildDatasetSummary(
  columns: string[],
  rows: Record<string, string>[],
): DatasetSummary {
  const profiles: ColumnProfile[] = columns.map((name) => {
    const rawValues = rows.map((r) => String(r[name] ?? '').trim())
    return buildColumnProfile(name, rawValues)
  })

  const entityKeys = detectEntityKeys(profiles)
  const timeColumns = detectTimeColumns(profiles)
  const measures = detectMeasures(profiles)

  // Mark entity-key columns so the LLM and commands know the grain
  for (const profile of profiles) {
    if (entityKeys.includes(profile.name)) profile.kind = 'id'
  }

  const funnels = detectFunnels(
    profiles,
    rows,
    entityKeys[0],
    timeColumns[0],
  )

  return {
    rowCount: rows.length,
    columnCount: columns.length,
    columns: profiles,
    candidateEntityKeys: entityKeys,
    candidateTimeColumns: timeColumns,
    candidateMeasures: measures,
    candidateFunnels: funnels,
  }
}

// ---------------------------------------------------------------------------
// Legacy type mapping (for DatasetPanel schema table)
// ---------------------------------------------------------------------------

function kindToLegacyType(kind: InferredKind): InferredType {
  if (kind === 'numeric') return 'number'
  if (kind === 'boolean') return 'boolean'
  return 'string'
}

// ---------------------------------------------------------------------------
// CSV parse entry point
// ---------------------------------------------------------------------------

export function parseCsvFile(file: File): Promise<ParsedDataset> {
  return new Promise((resolve, reject) => {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      dynamicTyping: false,
      complete: (results) => {
        const fields = results.meta.fields?.filter(Boolean) as
          | string[]
          | undefined
        if (!fields?.length) {
          reject(new Error('No columns found. Is the first row a header row?'))
          return
        }

        const rows = (results.data as Record<string, string>[]).filter((row) =>
          fields.some((f) => String(row[f] ?? '').trim() !== ''),
        )

        const summary = buildDatasetSummary(fields, rows)

        const schema: ColumnSchema[] = summary.columns.map((p) => ({
          name: p.name,
          type: kindToLegacyType(p.kind),
        }))

        resolve({
          columns: fields,
          rows,
          schema,
          summary,
          rowCount: rows.length,
          previewRows: rows.slice(0, PREVIEW_LIMIT),
        })
      },
      error: (err) => reject(err),
    })
  })
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}
