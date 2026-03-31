import type { ParsedDataset } from './csv'
import type { DatasetContextPayload } from './datasetContext'
import { runInsightPipeline } from './insights'

export type BuiltinCommand =
  | 'summary'
  | 'anomalies'
  | 'trends'
  | 'report'
  | 'schema'
  | 'entities'
  | 'time'
  | 'funnels'
  | 'chart'
  | 'line'
  | 'insights'

const COMMAND_RE =
  /^\/(summary|anomalies|trends|report|schema|entities|time|funnels|chart|line|insights)(?:\s|$)/i

/** Matches /chart or /line when not at string start, e.g. "create a /line graph". */
const CHART_LINE_EMBEDDED_RE =
  /(?:^|\s)\/(chart|line)(?=\s|$)/i

export function parseBuiltinCommand(input: string): BuiltinCommand | null {
  const t = input.trim()
  const m = t.match(COMMAND_RE)
  if (m) return m[1]!.toLowerCase() as BuiltinCommand
  const c = t.match(CHART_LINE_EMBEDDED_RE)
  if (c) return c[1]!.toLowerCase() as BuiltinCommand
  return null
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function parseNumberCell(raw: string): number | null {
  const s = String(raw ?? '').trim()
  if (s === '') return null
  const n = Number(s.replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

function isMissing(raw: string): boolean {
  return String(raw ?? '').trim() === ''
}

function quantile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN
  const idx = (sorted.length - 1) * p
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  if (lo === hi) return sorted[lo]!
  return sorted[lo]! * (hi - idx) + sorted[hi]! * (idx - lo)
}

function pearson(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length)
  if (n < 3) return null
  let mx = 0, my = 0
  for (let i = 0; i < n; i++) { mx += xs[i]!; my += ys[i]! }
  mx /= n; my /= n
  let num = 0, dx = 0, dy = 0
  for (let i = 0; i < n; i++) {
    const vx = xs[i]! - mx, vy = ys[i]! - my
    num += vx * vy; dx += vx * vx; dy += vy * vy
  }
  const den = Math.sqrt(dx * dy)
  if (den === 0) return null
  return num / den
}

function rowSignature(row: Record<string, string>, columns: string[]): string {
  return columns.map((c) => String(row[c] ?? '').trim()).join('\x1e')
}

function tryParseDate(raw: string): number | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  const t = Date.parse(s)
  return Number.isFinite(t) ? t : null
}

/** Section = heading line + body lines printed as separate terminal lines. */
export interface CommandOutputSection {
  heading: string
  lines: string[]
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`
}

function fmtNum(n: number, dp = 4): string {
  return Number.isFinite(n) ? n.toFixed(dp) : String(n)
}

// ---------------------------------------------------------------------------
// /schema — uses new InferredKind
// ---------------------------------------------------------------------------

export function buildSchemaOutput(
  dataset: ParsedDataset,
  fileLabel: string | null,
): CommandOutputSection[] {
  const { columns, summary } = dataset
  const meta: string[] = []
  if (fileLabel) meta.push(`file: ${fileLabel}`)
  meta.push(
    `rows: ${summary.rowCount}`,
    `columns: ${columns.length}`,
    ...(summary.candidateEntityKeys.length
      ? [`entity keys: ${summary.candidateEntityKeys.join(', ')}`]
      : []),
    ...(summary.candidateTimeColumns.length
      ? [`time columns: ${summary.candidateTimeColumns.join(', ')}`]
      : []),
  )

  const table: string[] = ['column'.padEnd(28) + 'kind'.padEnd(14) + 'nullable  distinct']
  for (const profile of summary.columns) {
    table.push(
      profile.name.slice(0, 26).padEnd(28) +
        profile.kind.padEnd(14) +
        pct(profile.nullableRate).padEnd(10) +
        pct(profile.distinctRate),
    )
  }

  return [
    { heading: 'overview', lines: meta },
    { heading: 'columns', lines: table },
  ]
}

// ---------------------------------------------------------------------------
// /summary — uses DatasetContextPayload (now includes dimensional hints)
// ---------------------------------------------------------------------------

export function buildSummaryOutput(
  dataset: ParsedDataset,
  ctx: DatasetContextPayload,
): CommandOutputSection[] {
  const { summary } = dataset
  const kindsCount = summary.columns.reduce<Record<string, number>>(
    (acc, p) => { acc[p.kind] = (acc[p.kind] ?? 0) + 1; return acc },
    {},
  )
  const kindStr = Object.entries(kindsCount)
    .map(([k, n]) => `${n} ${k}`)
    .join(' · ')

  const sections: CommandOutputSection[] = [
    {
      heading: 'shape',
      lines: [`${ctx.rowCount} rows × ${ctx.columns.length} columns`, kindStr],
    },
  ]

  // Dimensional hints
  const dimLines: string[] = []
  if (ctx.candidateEntityKeys.length)
    dimLines.push(`entity keys : ${ctx.candidateEntityKeys.join(', ')}`)
  if (ctx.candidateTimeColumns.length)
    dimLines.push(`time columns: ${ctx.candidateTimeColumns.join(', ')}`)
  if (ctx.candidateMeasures.length)
    dimLines.push(`measures    : ${ctx.candidateMeasures.join(', ')}`)
  if (ctx.candidateFunnels.length)
    dimLines.push(`funnels     : ${ctx.candidateFunnels.join(', ')}`)
  if (dimLines.length)
    sections.push({ heading: 'dimensional hints', lines: dimLines })

  // Missing values
  const missLines: string[] = []
  for (const col of dataset.columns) {
    const m = ctx.missingByColumn[col]
    if (!m || m.count === 0) continue
    missLines.push(`${col}: ${m.count} missing (${pct(m.rate)})`)
  }
  sections.push({
    heading: 'missing values',
    lines: missLines.length ? missLines : ['no missing values detected'],
  })

  // Numeric summaries — include p25/p75 now
  if (ctx.numericSummaries.length > 0) {
    const lines = ctx.numericSummaries.map(
      (n) =>
        `${n.column}: n=${n.nonNullCount} ` +
        `mean=${fmtNum(n.mean)} median=${fmtNum(n.median)} ` +
        `std=${fmtNum(n.std)} [${fmtNum(n.min, 2)}..${fmtNum(n.max, 2)}]`,
    )
    sections.push({ heading: 'numeric summaries', lines })
  }

  // Time columns
  if (ctx.timeColumns.length > 0) {
    const lines = ctx.timeColumns.map(
      (t) => `${t.column}: ${t.minTs.slice(0, 10)} → ${t.maxTs.slice(0, 10)} (${t.spanDays} days)`,
    )
    sections.push({ heading: 'time columns', lines })
  }

  // Categorical tops
  if (ctx.categoricalTopValues.length > 0) {
    const lines = ctx.categoricalTopValues.map((c) => {
      const top = c.topValues
        .map((t) => `${JSON.stringify(t.value)}×${t.count}`)
        .join(', ')
      return `${c.column}: missing=${c.missing} · top → ${top || '(empty)'}`
    })
    sections.push({ heading: 'categorical / text tops', lines })
  }

  const sampleLines = ctx.sampleRows.map((row, i) => {
    const bits = dataset.columns
      .slice(0, 6)
      .map((c) => `${c}=${JSON.stringify(row[c] ?? '')}`)
    const more =
      dataset.columns.length > 6
        ? ` … (+${dataset.columns.length - 6} cols)`
        : ''
    return `row ${i + 1}: ${bits.join('; ')}${more}`
  })
  sections.push({ heading: 'first rows (truncated)', lines: sampleLines })

  return sections
}

// ---------------------------------------------------------------------------
// /entities — dedicated entity-key view
// ---------------------------------------------------------------------------

export function buildEntitiesOutput(dataset: ParsedDataset): CommandOutputSection[] {
  const { summary, rows } = dataset
  const sections: CommandOutputSection[] = []

  if (summary.candidateEntityKeys.length === 0) {
    return [
      {
        heading: 'entity keys',
        lines: [
          'no candidate entity keys detected',
          '(no columns with >95% distinctness and <2% nulls)',
        ],
      },
    ]
  }

  const keyLines: string[] = []
  for (const key of summary.candidateEntityKeys) {
    const profile = summary.columns.find((p) => p.name === key)
    if (!profile) continue
    keyLines.push(
      `${key}: distinct=${pct(profile.distinctRate)} nullable=${pct(profile.nullableRate)} examples=${profile.exampleValues.slice(0, 3).join(', ')}`,
    )
  }
  sections.push({ heading: 'candidate entity keys (grain identifiers)', lines: keyLines })

  // Check join-ability: are any pairs fully disjoint or fully overlapping?
  if (summary.candidateEntityKeys.length > 1) {
    const crossLines: string[] = []
    const sets = summary.candidateEntityKeys.map((k) => ({
      name: k,
      values: new Set(rows.map((r) => String(r[k] ?? '').trim()).filter(Boolean)),
    }))
    for (let i = 0; i < sets.length; i++) {
      for (let j = i + 1; j < sets.length; j++) {
        const a = sets[i]!
        const b = sets[j]!
        const overlap = [...a.values].filter((v) => b.values.has(v)).length
        crossLines.push(
          `${a.name} ∩ ${b.name}: ${overlap} shared values (of ${a.values.size} / ${b.values.size})`,
        )
      }
    }
    sections.push({ heading: 'key overlap (join-ability hint)', lines: crossLines })
  }

  return sections
}

// ---------------------------------------------------------------------------
// /time — time column detail
// ---------------------------------------------------------------------------

export function buildTimeOutput(dataset: ParsedDataset): CommandOutputSection[] {
  const { summary, rows } = dataset
  const sections: CommandOutputSection[] = []

  if (summary.candidateTimeColumns.length === 0) {
    return [
      {
        heading: 'time columns',
        lines: ['no time columns detected (no column with ≥90% ISO-date parseable values)'],
      },
    ]
  }

  for (const colName of summary.candidateTimeColumns) {
    const profile = summary.columns.find((p) => p.name === colName)
    const ts = profile?.timeStats
    const lines: string[] = []
    if (ts) {
      lines.push(`range   : ${ts.minTs.slice(0, 10)} → ${ts.maxTs.slice(0, 10)}`)
      lines.push(`span    : ${ts.spanDays} days`)
    }
    lines.push(
      `nullable: ${pct(profile?.nullableRate ?? 0)}`,
      `distinct: ${pct(profile?.distinctRate ?? 0)} (${Math.round((profile?.distinctRate ?? 0) * rows.length)} unique timestamps)`,
    )

    // Check monotonicity within first candidate entity key
    const entityKey = summary.candidateEntityKeys[0]
    if (entityKey) {
      const groups = new Map<string, number[]>()
      for (const row of rows) {
        const e = row[entityKey]
        const t = tryParseDate(row[colName] ?? '')
        if (!e || t == null) continue
        const g = groups.get(e) ?? []
        g.push(t)
        groups.set(e, g)
      }
      let mono = 0
      let total = 0
      for (const tsList of groups.values()) {
        if (tsList.length < 2) continue
        total++
        const sorted = [...tsList].sort((a, b) => a - b)
        if (sorted.every((v, i) => i === 0 || v >= sorted[i - 1]!)) mono++
      }
      if (total > 0) {
        lines.push(
          `monotonic within ${entityKey}: ${mono}/${total} entities (${pct(mono / total)})`,
        )
      }
    }

    sections.push({ heading: `time column: ${colName}`, lines })
  }

  return sections
}

// ---------------------------------------------------------------------------
// /funnels — ordered-categorical / funnel view
// ---------------------------------------------------------------------------

export function buildFunnelsOutput(dataset: ParsedDataset): CommandOutputSection[] {
  const { summary } = dataset
  const sections: CommandOutputSection[] = []

  if (summary.candidateFunnels.length === 0) {
    return [
      {
        heading: 'funnels',
        lines: [
          'no funnel-like columns detected',
          '(need categoricals with 3–20 values and consistent state transitions per entity)',
        ],
      },
    ]
  }

  for (const col of summary.candidateFunnels) {
    const profile = summary.columns.find((p) => p.name === col)
    const cats = profile?.topCategories ?? []
    const lines: string[] = [
      `states (${cats.length}): ${cats.map((c) => `${JSON.stringify(c.value)}×${c.count}`).join(', ')}`,
      'transitions detected across entity timeline (use /report or ask for full transition matrix)',
    ]
    sections.push({ heading: `funnel candidate: ${col}`, lines })
  }

  return sections
}

// ---------------------------------------------------------------------------
// /anomalies
// ---------------------------------------------------------------------------

export function buildAnomaliesOutput(dataset: ParsedDataset): CommandOutputSection[] {
  const { columns, rows, rowCount, summary } = dataset
  const sections: CommandOutputSection[] = []

  const highMissing: string[] = []
  for (const col of columns) {
    let miss = 0
    for (const row of rows) {
      if (isMissing(row[col] ?? '')) miss++
    }
    const rate = rowCount ? miss / rowCount : 0
    if (rate >= 0.1 && miss > 0) {
      highMissing.push(`${col}: ${miss} (${pct(rate)})`)
    }
  }
  sections.push({
    heading: 'high missingness (≥10%)',
    lines: highMissing.length ? highMissing : ['none above threshold'],
  })

  const numericProfiles = summary.columns.filter((p) => p.kind === 'numeric')
  const outlierLines: string[] = []
  for (const profile of numericProfiles) {
    const vals: number[] = []
    for (const row of rows) {
      const p = parseNumberCell(row[profile.name] ?? '')
      if (p != null) vals.push(p)
    }
    if (vals.length < 4) continue
    const sorted = [...vals].sort((a, b) => a - b)
    const q1 = quantile(sorted, 0.25)
    const q3 = quantile(sorted, 0.75)
    const iqr = q3 - q1
    const lo = q1 - 1.5 * iqr
    const hi = q3 + 1.5 * iqr
    const outside = vals.filter((v) => v < lo || v > hi)
    if (outside.length > 0) {
      outlierLines.push(
        `${profile.name}: ${outside.length} values outside [${lo.toFixed(3)}, ${hi.toFixed(3)}] (Tukey, n=${vals.length})`,
      )
    }
  }
  sections.push({
    heading: 'numeric outliers (IQR fences)',
    lines: outlierLines.length ? outlierLines : ['no strong IQR outliers flagged'],
  })

  const sigCount = new Map<string, number>()
  for (const row of rows) {
    const s = rowSignature(row, columns)
    sigCount.set(s, (sigCount.get(s) ?? 0) + 1)
  }
  let dupGroups = 0
  let dupRows = 0
  for (const [, c] of sigCount) {
    if (c > 1) { dupGroups++; dupRows += c - 1 }
  }
  sections.push({
    heading: 'duplicate rows',
    lines: [
      dupGroups > 0
        ? `${dupGroups} duplicate signature(s); ${dupRows} redundant row(s)`
        : 'no duplicate full-row signatures',
    ],
  })

  const constant: string[] = []
  for (const col of columns) {
    const seen = new Set<string>()
    for (const row of rows) {
      seen.add(String(row[col] ?? '').trim())
      if (seen.size > 2) break
    }
    if (seen.size === 1 && rowCount > 1) constant.push(col)
  }
  sections.push({
    heading: 'constant columns',
    lines: constant.length ? constant : ['none'],
  })

  // Mixed-type suspicious columns (kind=text but most values numeric-ish)
  const mixedLines: string[] = []
  for (const profile of summary.columns) {
    if (profile.kind !== 'text') continue
    let numLike = 0
    let n = 0
    for (const row of rows) {
      const raw = String(row[profile.name] ?? '').trim()
      if (!raw) continue
      n++
      if (parseNumberCell(raw) != null) numLike++
    }
    if (n > 5 && numLike / n > 0.5 && numLike / n < 0.95) {
      mixedLines.push(
        `${profile.name}: ${pct(numLike / n)} numeric-parseable but typed as text — possible mixed or locale issue`,
      )
    }
  }
  if (mixedLines.length) {
    sections.push({ heading: 'possibly mixed-type columns', lines: mixedLines })
  }

  return sections
}

// ---------------------------------------------------------------------------
// /trends
// ---------------------------------------------------------------------------

export function buildTrendsOutput(dataset: ParsedDataset): CommandOutputSection[] {
  const { columns, rows, rowCount, summary } = dataset
  const sections: CommandOutputSection[] = []

  const timeCol = summary.candidateTimeColumns[0]

  if (timeCol) {
    const numCol = summary.candidateMeasures[0]
    if (numCol) {
      const pairs: { t: number; v: number }[] = []
      for (const row of rows) {
        const ts = tryParseDate(row[timeCol] ?? '')
        const v = parseNumberCell(row[numCol] ?? '')
        if (ts != null && v != null) pairs.push({ t: ts, v })
      }
      pairs.sort((a, b) => a.t - b.t)
      if (pairs.length >= 6) {
        const third = Math.floor(pairs.length / 3)
        const mean = (arr: typeof pairs) =>
          arr.reduce((s, p) => s + p.v, 0) / arr.length
        const mEarly = mean(pairs.slice(0, third))
        const mLate = mean(pairs.slice(-third))
        const delta = mLate - mEarly
        sections.push({
          heading: `temporal signal: ${timeCol} × ${numCol}`,
          lines: [
            `early third mean: ${fmtNum(mEarly)} · late third mean: ${fmtNum(mLate)} · delta: ${fmtNum(delta)}`,
            delta === 0
              ? 'flat across thirds'
              : delta > 0
                ? 'late window higher on average (descriptive only)'
                : 'late window lower on average (descriptive only)',
          ],
        })
      } else {
        sections.push({
          heading: `temporal signal: ${timeCol} × ${numCol}`,
          lines: [`only ${pairs.length} aligned pairs — too few for third-split`],
        })
      }
    } else {
      sections.push({
        heading: 'temporal signal',
        lines: [`time column detected: ${timeCol} — no numeric measure to pair with`],
      })
    }
  } else {
    // Fallback: heuristic date column scan (no strong time column detected)
    const dateScores = new Map<string, number>()
    for (const col of columns) {
      let ok = 0, n = 0
      for (const row of rows) {
        const raw = row[col] ?? ''
        if (isMissing(raw)) continue
        n++
        if (tryParseDate(raw) != null) ok++
      }
      if (n > 0) dateScores.set(col, ok / n)
    }
    const datePick = [...dateScores.entries()]
      .filter(([, s]) => s >= 0.6 && s * rowCount >= 3)
      .sort((a, b) => b[1] - a[1])[0]
    if (datePick) {
      sections.push({
        heading: 'temporal signal',
        lines: [
          `weak date-like column: ${datePick[0]} (${pct(datePick[1])} parseable) — did not meet strong threshold`,
        ],
      })
    } else {
      sections.push({
        heading: 'temporal signal',
        lines: ['no time column detected — load data with a date/datetime column for trend analysis'],
      })
    }
  }

  // Correlations across all measure pairs
  const numericCols = summary.candidateMeasures
  const pairs: { a: string; b: string; r: number; n: number }[] = []
  for (let i = 0; i < numericCols.length; i++) {
    for (let j = i + 1; j < numericCols.length; j++) {
      const ca = numericCols[i]!
      const cb = numericCols[j]!
      const xs: number[] = []
      const ys: number[] = []
      for (const row of rows) {
        const xa = parseNumberCell(row[ca] ?? '')
        const xb = parseNumberCell(row[cb] ?? '')
        if (xa != null && xb != null) { xs.push(xa); ys.push(xb) }
      }
      const r = pearson(xs, ys)
      if (r != null && !Number.isNaN(r)) pairs.push({ a: ca, b: cb, r, n: xs.length })
    }
  }
  pairs.sort((x, y) => Math.abs(y.r) - Math.abs(x.r))
  sections.push({
    heading: 'measure correlations (Pearson r)',
    lines:
      pairs.slice(0, 8).length > 0
        ? pairs
            .slice(0, 8)
            .map((p) => `${p.a} vs ${p.b}: r=${p.r.toFixed(3)} (n=${p.n})`)
        : ['insufficient aligned numeric pairs'],
  })

  return sections
}

// ---------------------------------------------------------------------------
// /insights — deterministic pipeline (no LLM)
// ---------------------------------------------------------------------------

export function buildInsightsOutput(dataset: ParsedDataset): CommandOutputSection[] {
  const findings = runInsightPipeline(dataset)
  if (findings.length === 0) {
    return [
      {
        heading: 'auto insights',
        lines: [
          'No findings — add time + numeric columns, or more rows, for stronger signals.',
        ],
      },
    ]
  }

  const headLines = [
    `${findings.length} finding(s) · deterministic rules, no LLM`,
    ...findings.map(
      (f) => `[${f.severity}] ${f.title}: ${f.summary}`,
    ),
  ]
  const sections: CommandOutputSection[] = [{ heading: 'auto insights', lines: headLines }]

  const detailCap = 6
  for (const f of findings.slice(0, detailCap)) {
    const lines = [f.detail]
    if (f.chartSuggestion) {
      lines.push(
        '',
        `suggested chart: X=${f.chartSuggestion.xColumn} · Y=${f.chartSuggestion.yColumn}`,
      )
    }
    sections.push({
      heading: `${f.severity} · ${f.title}`,
      lines,
    })
  }
  if (findings.length > detailCap) {
    sections.push({
      heading: 'more',
      lines: [
        `${findings.length - detailCap} additional card(s) in the left “Auto insights” panel.`,
      ],
    })
  }

  return sections
}

// ---------------------------------------------------------------------------
// /report system prompt
// ---------------------------------------------------------------------------

export function reportPrompt(): string {
  return `Using ONLY the dataset context JSON below, write an analytical report for stakeholders.

The context now includes dimensional hints: candidateEntityKeys (grain), candidateTimeColumns (time axis), candidateMeasures (aggregatable metrics), and candidateFunnels (ordered state sequences). Use these to frame your analysis.

Structure your answer with exactly these four top-level sections (use ## headings):

## Executive summary
Brief, decision-oriented overview grounded in the supplied statistics and samples.

## Key findings
Bullet list of the most important patterns; cite column names, numbers, and dimensional context.

## Risks / anomalies
Data quality issues, limitations, outliers, missingness, or ambiguity implied by the context.

## Recommendations
Practical next steps (validation, collection changes, further analysis). Do not invent metrics absent from the context.

Be concise. If the context is insufficient for a section, say so explicitly.`
}
