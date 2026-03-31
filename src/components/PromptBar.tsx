import { type FormEvent, useRef } from 'react'

export function PromptBar({
  value,
  onChange,
  onSubmit,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  onSubmit: () => void
  disabled?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!value.trim() || disabled) return
    onSubmit()
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex shrink-0 items-center gap-2 border-b border-line bg-panel px-3 py-2.5"
    >
      <span
        className="select-none font-mono text-[12px] text-accent-blue"
        aria-hidden
      >
        ›
      </span>
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        placeholder="Ask a question or type a command…"
        className="min-w-0 flex-1 bg-transparent font-mono text-[12px] text-fg-bright placeholder:text-fg-dim outline-none disabled:opacity-50"
        autoComplete="off"
        spellCheck={false}
        aria-label="Command or question input"
      />
      <button
        type="submit"
        disabled={disabled || !value.trim()}
        className="shrink-0 rounded border border-line px-2.5 py-1 font-mono text-[11px] text-fg-dim transition-colors hover:border-accent/40 hover:text-accent disabled:pointer-events-none disabled:opacity-40"
      >
        return
      </button>
    </form>
  )
}
