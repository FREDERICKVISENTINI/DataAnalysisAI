import { useMemo, useState } from 'react'
import type { Finding } from '../lib/insights'

function severityStyles(sev: Finding['severity']): string {
  switch (sev) {
    case 'alert':
      return 'border-red-500/35 bg-red-500/10 text-fg'
    case 'watch':
      return 'border-amber-500/35 bg-amber-500/10 text-fg'
    default:
      return 'border-line bg-input/25 text-fg'
  }
}

function severityLabel(sev: Finding['severity']): string {
  switch (sev) {
    case 'alert':
      return 'alert'
    case 'watch':
      return 'watch'
    default:
      return 'info'
  }
}

export function InsightFeed({
  findings,
  onChartSuggestion,
}: {
  findings: Finding[]
  onChartSuggestion?: (x: string, y: string) => void
}) {
  const [openId, setOpenId] = useState<string | null>(null)

  const counts = useMemo(() => {
    let a = 0,
      w = 0,
      i = 0
    for (const f of findings) {
      if (f.severity === 'alert') a++
      else if (f.severity === 'watch') w++
      else i++
    }
    return { a, w, i }
  }, [findings])

  if (findings.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-panel">
        <header className="shrink-0 border-b border-line px-4 py-2 text-[11px] uppercase tracking-widest text-fg-dim">
          Auto insights
        </header>
        <p className="px-4 py-4 font-mono text-[11px] leading-relaxed text-fg-dim">
          No findings for this file yet. Load data with time + numeric measures for
          trends and spike detection; swimming-style column names unlock pacing
          checks.
        </p>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-panel">
      <header className="shrink-0 border-b border-line px-4 py-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-[11px] uppercase tracking-widest text-fg-dim">
            Auto insights
          </span>
          <span className="font-mono text-[10px] text-fg-dim">
            {counts.a > 0 && (
              <span className="text-red-400/90">{counts.a} alert </span>
            )}
            {counts.w > 0 && (
              <span className="text-amber-400/90">{counts.w} watch </span>
            )}
            <span>{counts.i} info</span>
          </span>
        </div>
        <p className="mt-1 font-mono text-[10px] leading-snug text-fg-dim">
          Deterministic rules on load — no AI. Use actions to open a matching chart.
        </p>
      </header>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3">
        {findings.map((f) => {
          const expanded = openId === f.id
          return (
            <article
              key={f.id}
              className={`rounded border px-3 py-2 transition-colors ${severityStyles(f.severity)}`}
            >
              <button
                type="button"
                onClick={() => setOpenId(expanded ? null : f.id)}
                className="flex w-full items-start gap-2 text-left"
              >
                <span
                  className={`mt-0.5 shrink-0 rounded px-1 py-px font-mono text-[9px] uppercase tracking-wide ${
                    f.severity === 'alert'
                      ? 'bg-red-500/25 text-red-200'
                      : f.severity === 'watch'
                        ? 'bg-amber-500/25 text-amber-100'
                        : 'bg-line/80 text-fg-dim'
                  }`}
                >
                  {severityLabel(f.severity)}
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-mono text-[11px] font-medium text-fg-bright">
                    {f.title}
                  </h3>
                  <p className="mt-1 font-mono text-[11px] leading-relaxed text-fg">
                    {f.summary}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-fg-dim">
                  {expanded ? '−' : '+'}
                </span>
              </button>

              {expanded && (
                <div className="mt-2 border-t border-line/60 pt-2 pl-1">
                  <p className="font-mono text-[11px] leading-relaxed text-fg-dim">
                    {f.detail}
                  </p>
                  {f.chartSuggestion && onChartSuggestion && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onChartSuggestion(
                          f.chartSuggestion!.xColumn,
                          f.chartSuggestion!.yColumn,
                        )
                      }}
                      className="mt-2 rounded border border-accent/40 bg-accent/10 px-2 py-1 font-mono text-[10px] text-accent transition-colors hover:border-accent/70 hover:bg-accent/15"
                    >
                      Plot {f.chartSuggestion.xColumn} × {f.chartSuggestion.yColumn}
                    </button>
                  )}
                </div>
              )}
            </article>
          )
        })}
      </div>
    </div>
  )
}
