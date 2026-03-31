export function AnalysisModal({
  open,
  loading,
  text,
  error,
  onClose,
}: {
  open: boolean
  loading: boolean
  text: string
  error: string | null
  onClose: () => void
}) {
  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="analysis-modal-title"
      aria-busy={loading}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded border border-line bg-panel shadow-xl">
        <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
          <h2
            id="analysis-modal-title"
            className="font-mono text-[12px] text-fg-bright"
          >
            Analysis
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-line px-2 py-1 font-mono text-[11px] text-fg-dim hover:border-accent/40 hover:text-accent"
          >
            close
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {error ? (
            <p className="font-mono text-[12px] leading-relaxed text-[#a08080]">
              {error}
            </p>
          ) : (
            <>
              {loading && !text ? (
                <p className="font-mono text-[12px] text-accent">
                  Analysing data…
                </p>
              ) : null}
              {text ? (
                <div className="font-mono text-[12px] leading-relaxed text-fg whitespace-pre-wrap">
                  {text}
                </div>
              ) : null}
              {loading && text ? (
                <p className="mt-3 font-mono text-[10px] text-fg-dim">
                  Still writing…
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
