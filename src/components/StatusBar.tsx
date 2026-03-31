export type StatusVariant = 'idle' | 'success' | 'error' | 'info'

export function StatusBar({
  message,
  variant,
}: {
  message: string | null
  variant: StatusVariant
}) {
  const display =
    message ??
    (variant === 'idle' ? 'Ready — upload a CSV to begin' : '')

  const bar =
    variant === 'error'
      ? 'border-l-2 border-l-[#8b6a6a] text-[#c4a8a8]'
      : variant === 'success'
        ? 'border-l-2 border-l-accent/70 text-accent'
        : variant === 'info'
          ? 'border-l-2 border-l-accent-blue/60 text-accent-blue'
          : 'border-l-2 border-l-transparent text-fg-dim'

  return (
    <footer
      role="status"
      aria-live="polite"
      className={`shrink-0 border-t border-line bg-surface px-3 py-2.5 font-mono text-[11px] leading-snug ${bar}`}
    >
      <span className="block min-w-0 break-words">{display}</span>
    </footer>
  )
}
