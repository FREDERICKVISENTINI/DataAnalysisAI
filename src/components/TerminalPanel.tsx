import { useEffect, useRef } from 'react'

export type TerminalLineKind =
  | 'system'
  | 'user'
  | 'muted'
  | 'error'
  | 'answer'
  | 'chart_cta'

export interface TerminalLine {
  id: string
  text: string
  kind?: TerminalLineKind
}

const kindClass: Record<TerminalLineKind, string> = {
  system: 'text-accent',
  user: 'text-fg-bright',
  muted: 'text-fg-dim',
  error: 'text-[#a08080]',
  answer: 'text-fg',
  chart_cta: 'text-fg-dim',
}

export function TerminalPanel({
  lines,
  streamingText,
  onOpenChart,
  chartOpenEnabled,
}: {
  lines: TerminalLine[]
  streamingText?: string | null
  /** Shown on chart_cta rows; opens the chart modal when session is still active. */
  onOpenChart?: () => void
  /** When false, button is disabled (e.g. chart session cleared). */
  chartOpenEnabled?: boolean
}) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [lines, streamingText])

  return (
    <div className="flex min-h-0 flex-1 flex-col border-l border-line bg-panel">
      <header className="shrink-0 border-b border-line px-4 py-2 text-[11px] uppercase tracking-widest text-fg-dim">
        Output
      </header>
      <div
        className="min-h-0 flex-1 overflow-y-auto px-4 py-3 font-mono text-[12px] leading-relaxed"
        role="log"
        aria-live="polite"
      >
        {lines.map((line) =>
          line.kind === 'chart_cta' ? (
            <div key={line.id} className="mt-1 mb-2">
              <button
                type="button"
                onClick={() => onOpenChart?.()}
                disabled={!chartOpenEnabled || !onOpenChart}
                className="rounded border border-line bg-input px-2.5 py-1 font-mono text-[11px] text-accent transition-colors hover:border-accent/50 disabled:pointer-events-none disabled:opacity-40"
              >
                Open chart
              </button>
            </div>
          ) : (
            <div
              key={line.id}
              className={`whitespace-pre-wrap break-words ${kindClass[line.kind ?? 'system']}`}
            >
              {line.text}
            </div>
          ),
        )}
        {streamingText != null && streamingText !== '' && (
          <div className="whitespace-pre-wrap break-words text-fg">{streamingText}</div>
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
