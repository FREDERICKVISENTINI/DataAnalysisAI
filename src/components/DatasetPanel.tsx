import { type DragEvent, useCallback, useState } from 'react'
import type { ParsedDataset } from '../lib/csv'
import { formatBytes } from '../lib/csv'

export function DatasetPanel({
  fileName,
  fileSize,
  dataset,
  onFile,
  busy,
}: {
  fileName: string | null
  fileSize: number | null
  dataset: ParsedDataset | null
  onFile: (file: File) => void
  busy: boolean
}) {
  const [drag, setDrag] = useState(false)

  const onDrop = useCallback(
    (e: DragEvent<HTMLLabelElement>) => {
      e.preventDefault()
      setDrag(false)
      const f = e.dataTransfer.files[0]
      if (f?.name.toLowerCase().endsWith('.csv')) onFile(f)
    },
    [onFile],
  )

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-panel">
      <header className="shrink-0 border-b border-line px-4 py-2 text-[11px] uppercase tracking-widest text-fg-dim">
        Dataset
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <label
          onDragOver={(e) => {
            e.preventDefault()
            setDrag(true)
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          className={`flex cursor-pointer flex-col gap-3 rounded border border-dashed px-4 py-6 transition-colors ${
            drag
              ? 'border-accent/50 bg-input/80'
              : 'border-line-soft bg-input/40 hover:border-line hover:bg-input/60'
          }`}
        >
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) onFile(f)
              e.target.value = ''
            }}
            disabled={busy}
          />
          <span className="font-mono text-[12px] text-fg-bright">
            {busy ? 'Reading CSV…' : 'Drop a CSV here or click to upload'}
          </span>
          <span className="font-mono text-[11px] text-fg-dim">
            UTF-8 · header row required
          </span>
        </label>

        {fileName && (
          <section className="mt-6 space-y-1 border-t border-line-soft pt-5">
            <h2 className="font-mono text-[10px] uppercase tracking-wider text-fg-dim">
              File
            </h2>
            <p className="break-all font-mono text-[12px] text-fg-bright">
              {fileName}
            </p>
            {fileSize != null && (
              <p className="font-mono text-[11px] text-fg-dim">
                {formatBytes(fileSize)}
              </p>
            )}
          </section>
        )}

        {dataset && (
          <>
            <section className="mt-5 space-y-2">
              <h2 className="font-mono text-[10px] uppercase tracking-wider text-fg-dim">
                Shape
              </h2>
              <p className="font-mono text-[12px] text-fg">
                <span className="text-accent">{dataset.rowCount}</span>
                <span className="text-fg-dim"> rows </span>
                <span className="text-accent-blue">×</span>
                <span className="text-fg-dim"> </span>
                <span className="text-accent-blue">{dataset.columns.length}</span>
                <span className="text-fg-dim"> columns</span>
              </p>
            </section>

            <section className="mt-5">
              <h2 className="mb-2 font-mono text-[10px] uppercase tracking-wider text-fg-dim">
                Schema
              </h2>
              <div className="overflow-x-auto rounded border border-line">
                <table className="w-full border-collapse font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-line bg-input/50 text-left text-fg-dim">
                      <th className="px-2 py-1.5 font-medium">column</th>
                      <th className="px-2 py-1.5 font-medium">type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dataset.schema.map((col) => (
                      <tr
                        key={col.name}
                        className="border-b border-line-soft last:border-0"
                      >
                        <td className="max-w-[140px] truncate px-2 py-1.5 text-fg-bright">
                          {col.name}
                        </td>
                        <td className="px-2 py-1.5 text-accent/90">{col.type}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="mt-5">
              <h2 className="mb-2 font-mono text-[10px] uppercase tracking-wider text-fg-dim">
                Preview
              </h2>
              <div className="overflow-x-auto rounded border border-line">
                <table className="w-max min-w-full border-collapse font-mono text-[10px]">
                  <thead>
                    <tr className="border-b border-line bg-input/50">
                      {dataset.columns.map((c) => (
                        <th
                          key={c}
                          className="max-w-[120px] truncate px-2 py-1.5 text-left font-medium text-fg-dim"
                        >
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {dataset.previewRows.map((row, ri) => (
                      <tr
                        key={ri}
                        className="border-b border-line-soft last:border-0"
                      >
                        {dataset.columns.map((c) => (
                          <td
                            key={c}
                            className="max-w-[120px] truncate px-2 py-1.5 text-fg"
                          >
                            {row[c] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
