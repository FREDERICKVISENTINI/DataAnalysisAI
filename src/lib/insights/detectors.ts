import type { ColumnProfile, ParsedDataset } from '../csv'
import { parseNumberCell } from '../parseCell'
import type { Finding, InsightSeverity } from './types'

function isMissing(raw: string): boolean {
  return String(raw ?? '').trim() === ''
}

function median(arr: number[]): number {
  if (arr.length === 0) return NaN
  const s = [...arr].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

function mean(arr: number[]): number {
  if (arr.length === 0) return NaN
  return arr.reduce((a, b) => a + b, 0) / arr.length
}

function stdSample(arr: number[]): number {
  if (arr.length < 2) return 0
  const m = mean(arr)
  return Math.sqrt(
    arr.reduce((s, v) => s + (v - m) ** 2, 0) / (arr.length - 1),
  )
}

function severityRank(s: InsightSeverity): number {
  return s === 'alert' ? 3 : s === 'watch' ? 2 : 1
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      severityRank(b.severity) - severityRank(a.severity) ||
      a.title.localeCompare(b.title),
  )
}

const SWIM_HINT =
  /swim|stroke|split|lap|freestyle|back|breast|fly|im\b|50m|100m|200m|400m|800m|1500|scy|scm|lcm|meet|heat|lane|dq\b|pb\b|seed/i

function swimContext(dataset: ParsedDataset): boolean {
  const names = dataset.columns.join(' ')
  return SWIM_HINT.test(names)
}

function numericProfiles(dataset: ParsedDataset): ColumnProfile[] {
  return dataset.summary.columns.filter(
    (p) => p.kind === 'numeric' && p.numericStats,
  )
}

export function detectSmallSample(dataset: ParsedDataset): Finding[] {
  if (dataset.rowCount >= 12) return []
  const swim = swimContext(dataset)
  return [
    {
      id: 'coverage:small_sample',
      severity: dataset.rowCount < 5 ? 'watch' : 'info',
      category: 'coverage',
      title: 'Small sample',
      summary: `Only ${dataset.rowCount} rows — patterns are fragile until you add more swims or history.`,
      detail:
        (swim
          ? 'For swimmer-level analytics, aim for dozens of timed efforts across meets; national rollups need much more.'
          : 'Statistical signals (outliers, trends) need more observations to be trustworthy.') +
        ' Re-run this panel after loading a fuller extract.',
    },
  ]
}

export function detectMissingOnKeyColumns(dataset: ParsedDataset): Finding[] {
  const { summary, columns: colNames, rows } = dataset
  const keyNames = new Set<string>([
    ...summary.candidateEntityKeys,
    ...summary.candidateMeasures.slice(0, 3),
    ...summary.candidateTimeColumns.slice(0, 1),
  ])
  const findings: Finding[] = []
  for (const name of colNames) {
    if (!keyNames.has(name)) continue
    const prof = summary.columns.find((p) => p.name === name)
    const rate = prof?.nullableRate ?? 0
    if (rate < 0.12) continue
    const missing = rows.filter((r) => isMissing(r[name] ?? '')).length
    findings.push({
      id: `quality:missing:${name}`,
      severity: rate >= 0.25 ? 'alert' : 'watch',
      category: 'quality',
      title: `Missing data · ${name}`,
      summary: `${Math.round(rate * 100)}% of rows lack “${name}” — rankings and splits will be biased.`,
      detail: `${missing} of ${dataset.rowCount} rows are empty for this field. For swimming feeds, check scratch/DQ exports and merge logic before trusting comparisons.`,
    })
  }
  return findings
}

export function detectZOutliers(dataset: ParsedDataset): Finding[] {
  const findings: Finding[] = []
  for (const prof of numericProfiles(dataset)) {
    const { name, numericStats: ns } = prof
    if (!ns || ns.std < 1e-9) continue
    const violations: { row: number; value: number; z: number }[] = []
    dataset.rows.forEach((row, i) => {
      const v = parseNumberCell(row[name] ?? '')
      if (v == null) return
      const z = (v - ns.mean) / ns.std
      if (Math.abs(z) > 3) violations.push({ row: i + 1, value: v, z })
    })
    if (violations.length === 0) continue
    violations.sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
    const worst = violations.slice(0, 3)
    const swim = swimContext(dataset)
    const highZ = violations.some((v) => Math.abs(v.z) >= 4)
    findings.push({
      id: `stat_outlier:z:${name}`,
      severity: highZ ? 'alert' : 'watch',
      category: 'stat_outlier',
      title: `Extreme values · ${name}`,
      summary: `${violations.length} row(s) sit beyond 3σ for ${name} (most extreme |z| ≈ ${Math.abs(violations[0]!.z).toFixed(1)}).`,
      detail:
        (swim
          ? 'Could be mis-keyed times, wrong event, or a genuine PB/outlier. '
          : 'Could be data entry errors or rare events. ') +
        `Examples (row #, value): ${worst.map((w) => `${w.row} → ${fmtNum(w.value)}`).join('; ')}.`,
      chartSuggestion: dataset.summary.candidateTimeColumns[0]
        ? {
            xColumn: dataset.summary.candidateTimeColumns[0]!,
            yColumn: name,
          }
        : undefined,
    })
  }
  return findings
}

export function detectMeanMedianSkew(dataset: ParsedDataset): Finding[] {
  const skewed: string[] = []
  for (const prof of numericProfiles(dataset)) {
    const ns = prof.numericStats
    if (!ns || ns.std < 1e-9) continue
    const gap = Math.abs(ns.mean - ns.p50) / ns.std
    if (gap > 0.55) skewed.push(prof.name)
  }
  if (skewed.length === 0) return []
  return [
    {
      id: 'distribution:skew:multi',
      severity: 'info',
      category: 'distribution',
      title: 'Skewed measures',
      summary: `${skewed.join(', ')} are asymmetric (mean vs median diverge) — averages will misrepresent “typical”.`,
      detail:
        'Prefer medians, box plots, or trimmed means when planning targets. In swimming, a few very slow swims (injury, off events) often pull the mean away from where most training sits.',
    },
  ]
}

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return '—'
  const a = Math.abs(n)
  if (a >= 1000 || (a > 0 && a < 0.01)) return n.toPrecision(4)
  return Number.isInteger(n) ? String(n) : n.toFixed(2)
}

export function detectSequenceSpike(dataset: ParsedDataset): Finding[] {
  const timeCol = dataset.summary.candidateTimeColumns[0]
  const measure =
    dataset.summary.candidateMeasures.find((m) => {
      const p = dataset.summary.columns.find((c) => c.name === m)
      return p?.kind === 'numeric'
    }) ?? null
  if (!measure) return []

  type Row = { idx: number; t: number; v: number }
  const pts: Row[] = []
  dataset.rows.forEach((row, i) => {
    const v = parseNumberCell(row[measure] ?? '')
    if (v == null) return
    let t = i
    if (timeCol) {
      const raw = row[timeCol] ?? ''
      const d = Date.parse(String(raw).trim())
      if (Number.isFinite(d)) t = d
    }
    pts.push({ idx: i, t, v })
  })
  if (pts.length < 6) return []

  pts.sort((a, b) => a.t - b.t || a.idx - b.idx)
  const diffs: number[] = []
  for (let i = 1; i < pts.length; i++) {
    diffs.push(pts[i]!.v - pts[i - 1]!.v)
  }
  const abs = diffs.map((d) => Math.abs(d))
  const med = median(abs)
  if (med === 0 || !Number.isFinite(med)) return []
  const maxAbs = Math.max(...abs)
  const maxIdx = abs.indexOf(maxAbs)
  if (maxAbs < 4 * med) return []

  const from = pts[maxIdx]!
  const to = pts[maxIdx + 1]!
  const swim = swimContext(dataset)
  return [
    {
      id: 'sequence:spike',
      severity: maxAbs > 8 * med ? 'alert' : 'watch',
      category: 'sequence',
      title: 'Sharp step in series',
      summary: `${measure} jumps by ${fmtNum(maxAbs)} between consecutive ordered points — much larger than typical step (~${fmtNum(med)}).`,
      detail:
        (swim
          ? 'Often a different event/distance, bad merge, or one-off meet conditions. '
          : 'Often a regime change, different cohort, or bad row. ') +
        `Transition around rows ${from.idx + 1} → ${to.idx + 1} (values ${fmtNum(from.v)} → ${fmtNum(to.v)}).`,
      chartSuggestion: timeCol
        ? { xColumn: timeCol, yColumn: measure }
        : undefined,
    },
  ]
}

export function detectCategoryDominance(dataset: ParsedDataset): Finding[] {
  const findings: Finding[] = []
  for (const prof of dataset.summary.columns) {
    if (prof.kind !== 'categorical' && prof.kind !== 'boolean') continue
    const top = prof.topCategories?.[0]
    if (!top) continue
    const total = prof.topCategories!.reduce((s, x) => s + x.count, 0)
    if (total < 8) continue
    const share = top.count / total
    if (share < 0.72) continue
    findings.push({
      id: `distribution:dominance:${prof.name}`,
      severity: 'info',
      category: 'distribution',
      title: `One value dominates · ${prof.name}`,
      summary: `“${truncate(top.value, 40)}” is ${Math.round(share * 100)}% of non-null ${prof.name} — comparisons across other buckets will be thin.`,
      detail:
        'Filters and national rollups can look “flat” when a single club, meet, or stroke swamps the file. Slice or stratify before interpreting aggregates.',
    })
  }
  return findings
}

function truncate(s: string, n: number): string {
  const t = String(s).trim()
  return t.length <= n ? t : `${t.slice(0, n - 1)}…`
}

export function detectEarlyLateTrend(dataset: ParsedDataset): Finding[] {
  const timeCol = dataset.summary.candidateTimeColumns[0]
  const measure =
    dataset.summary.candidateMeasures.find((m) => {
      const p = dataset.summary.columns.find((c) => c.name === m)
      return p?.kind === 'numeric'
    }) ?? null
  if (!measure) return []

  type P = { t: number; v: number; idx: number }
  const pts: P[] = []
  dataset.rows.forEach((row, i) => {
    const v = parseNumberCell(row[measure] ?? '')
    if (v == null) return
    let t = i
    if (timeCol) {
      const d = Date.parse(String(row[timeCol] ?? '').trim())
      if (Number.isFinite(d)) t = d
    }
    pts.push({ t, v, idx: i })
  })
  if (pts.length < 10) return []

  pts.sort((a, b) => a.t - b.t || a.idx - b.idx)
  const n = pts.length
  const k = Math.max(2, Math.floor(n * 0.2))
  const early = pts.slice(0, k).map((p) => p.v)
  const late = pts.slice(-k).map((p) => p.v)
  const mE = mean(early)
  const mL = mean(late)
  const pool = pts.map((p) => p.v)
  const sd = stdSample(pool)
  if (!Number.isFinite(sd) || sd < 1e-9) return []
  const delta = mL - mE
  if (Math.abs(delta) < 0.85 * sd) return []

  const swim = swimContext(dataset)
  const improved = delta < 0
  const direction = improved ? 'improved' : 'worsened'
  const swimNote = swim
    ? improved
      ? ' (lower time = faster — good direction for raw times).'
      : ' (higher time — check rest, illness, or event mix).'
    : ''

  return [
    {
      id: 'trend:early_late',
      severity: Math.abs(delta) > 1.4 * sd ? 'watch' : 'info',
      category: 'trend',
      title: 'Early vs recent window',
      summary: `${measure} ${direction} from ~${fmtNum(mE)} (first ${k} ordered points) to ~${fmtNum(mL)} (last ${k}).${swimNote}`,
      detail:
        `Effect size ≈ ${(Math.abs(delta) / sd).toFixed(2)} within-file standard deviations. ` +
        (timeCol
          ? `Ordering uses “${timeCol}”.`
          : 'Ordering uses row order — prefer a real date column for meet timelines.') +
        ' Mixing events or age groups can fake a “trend”.',
      chartSuggestion: timeCol
        ? { xColumn: timeCol, yColumn: measure }
        : undefined,
    },
  ]
}

/** Two split-like numeric columns → second slower than first = pacing fade. */
export function detectSwimPacingFade(dataset: ParsedDataset): Finding[] {
  if (!swimContext(dataset)) return []

  const splitLike = (name: string) => {
    const l = name.toLowerCase()
    return (
      /split|lap|50|100|150|200/.test(l) &&
      dataset.summary.columns.find((p) => p.name === name)?.kind === 'numeric'
    )
  }
  const candidates = dataset.columns.filter(splitLike)
  if (candidates.length < 2) return []

  const [a, b] = [candidates[0]!, candidates[1]!]
  let fade = 0
  let n = 0
  let maxRatio = 0
  for (const row of dataset.rows) {
    const v1 = parseNumberCell(row[a] ?? '')
    const v2 = parseNumberCell(row[b] ?? '')
    if (v1 == null || v2 == null || v1 <= 0) continue
    n++
    const ratio = v2 / v1
    if (ratio > maxRatio) maxRatio = ratio
    if (ratio > 1.12) fade++
  }
  if (n < 5 || fade < Math.max(2, Math.ceil(n * 0.15))) return []

  return [
    {
      id: 'swim_pacing:fade',
      severity: fade > n * 0.35 ? 'watch' : 'info',
      category: 'swim_pacing',
      title: 'Pacing fade pattern',
      summary: `In ${fade} of ${n} rows, “${b}” is >12% higher than “${a}” — late segments are systematically slower.`,
      detail:
        'If these are cumulative splits, that can be normal; if they are per-lap equivalents, review technique endurance or race plan. Compare within the same distance/stroke only.',
      chartSuggestion: { xColumn: a, yColumn: b },
    },
  ]
}

export function detectDuplicateEntityMeasure(dataset: ParsedDataset): Finding[] {
  const entity =
    dataset.summary.candidateEntityKeys[0] ??
    dataset.columns.find((c) =>
      /swimmer|athlete|name|member|id/i.test(c),
    ) ??
    null
  const measure =
    dataset.summary.candidateMeasures.find((m) => {
      const p = dataset.summary.columns.find((c) => c.name === m)
      return p?.kind === 'numeric'
    }) ?? null
  if (!entity || !measure) return []

  const map = new Map<string, number[]>()
  dataset.rows.forEach((row, i) => {
    const e = String(row[entity] ?? '').trim()
    if (!e) return
    const v = parseNumberCell(row[measure] ?? '')
    if (v == null) return
    const arr = map.get(e) ?? []
    arr.push(i)
    map.set(e, arr)
  })

  let dupSwimmers = 0
  for (const [, idxs] of map) {
    if (idxs.length >= 2) dupSwimmers++
  }
  if (dupSwimmers < 3 && map.size < 8) return []

  return [
    {
      id: 'entity:repeat_efforts',
      severity: 'info',
      category: 'entity',
      title: 'Repeated efforts per entity',
      summary: `${dupSwimmers} entities have multiple “${measure}” readings — good for progression; watch for duplicate meet rows.`,
      detail:
        `Keyed on “${entity}”. De-duplicate on (meet, event, round) before national aggregates; use best-of or latest policy explicitly.`,
    },
  ]
}
