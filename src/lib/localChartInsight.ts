import { buildDatasetContext } from './datasetContext'
import type { BuildChartSeriesMultiResult } from './chartSeries'
import type { ParsedDataset } from './csv'

/**
 * Plain-English chart read from loaded data + plotted series only.
 * Runs entirely in the browser — no API.
 */
export function buildLocalChartInsight(
  dataset: ParsedDataset,
  xCols: string[],
  yCols: string[],
  multi: BuildChartSeriesMultiResult,
): string {
  const ctx = buildDatasetContext(dataset)
  const lines: string[] = []

  lines.push(
    `You’re looking at ${yCols.join(', ')} over X (${xCols.join(' · ')}). The first X column sets sort order (${multi.xSortMode}); multiple X values are joined on the axis label.`,
  )

  if (multi.error) {
    lines.push('')
    lines.push(`Chart issue: ${multi.error}`)
    lines.push(
      'Fix the axis picks above, or check that Y columns are numeric and X/Y don’t overlap.',
    )
    lines.push('')
    lines.push(footer())
    return lines.join('\n')
  }

  lines.push('')
  lines.push(
    `${multi.data.length} points drawn along the line; ${multi.skippedRows} rows skipped (empty / non‑numeric Y, or X that doesn’t parse in date/number mode).`,
  )

  if (multi.data.length === 0) {
    lines.push('')
    lines.push(
      'Nothing to summarise on the line yet — loosen filters or pick columns with more complete numeric pairs.',
    )
    lines.push('')
    lines.push(footer())
    return lines.join('\n')
  }

  for (let i = 0; i < yCols.length; i++) {
    const key = multi.seriesKeys[i]
    if (!key) continue
    const vals = multi.data
      .map((r) => Number(r[key]))
      .filter((v) => Number.isFinite(v))
    if (vals.length === 0) continue
    const min = Math.min(...vals)
    const max = Math.max(...vals)
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length
    const ns = ctx.numericSummaries.find((s) => s.column === yCols[i])
    let extra = ''
    if (ns) {
      extra = ` In the full table, mean is about ${fmt(ns.mean)} with values from ${fmt(ns.min)} to ${fmt(ns.max)}.`
    }
    lines.push('')
    lines.push(
      `• ${yCols[i]}: on this line, values run from ${fmt(min)} to ${fmt(max)} (mean ${fmt(mean)}).${extra}`,
    )
  }

  for (const c of [...xCols, ...yCols]) {
    const m = ctx.missingByColumn[c]
    if (m && m.rate >= 0.1) {
      lines.push('')
      lines.push(
        `• ${c} is missing in roughly ${pct(m.rate)} of rows — treat gaps as real noise, not just chart quirks.`,
      )
    }
  }

  lines.push('')
  lines.push(
    'Patterns: compare the line slope to the full-dataset means above; flat lines often mean little change across the ordered X, or too few distinct X values.',
  )
  lines.push('')
  lines.push(footer())
  return lines.join('\n')
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return '—'
  const a = Math.abs(n)
  if (a >= 1000 || (a > 0 && a < 0.01)) return n.toPrecision(3)
  return Number.isInteger(n) ? String(n) : n.toFixed(2)
}

function pct(r: number): string {
  return `${Math.round(r * 100)}%`
}

function footer(): string {
  return 'This is a quick local read from your CSV summaries and the points actually plotted — no cloud model involved.'
}
