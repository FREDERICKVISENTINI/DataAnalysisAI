import { useEffect, useMemo, useState } from 'react'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { buildLocalChartInsight } from '../lib/localChartInsight'
import {
  buildChartSeriesMulti,
  firstAvailableColumn,
  MAX_AXIS_VARIABLES,
} from '../lib/chartSeries'
import type { ParsedDataset } from '../lib/csv'

const SERIES_STROKES = [
  '#6d9b83',
  '#6b8fa3',
  '#a898c8',
  '#c4a070',
  '#7eb8c9',
  '#b08a8a',
  '#8fbc9a',
  '#c9b87e',
]

function columnLabel(dataset: ParsedDataset, name: string): string {
  const k =
    dataset.summary.columns.find((c) => c.name === name)?.kind ?? 'unknown'
  return `${name} (${k})`
}

function optionsForX(
  dataset: ParsedDataset,
  xColumns: string[],
  yColumns: string[],
  index: number,
): string[] {
  const exclude = new Set(yColumns)
  xColumns.forEach((c, j) => {
    if (j !== index) exclude.add(c)
  })
  return dataset.columns.filter((c) => !exclude.has(c))
}

function optionsForY(
  dataset: ParsedDataset,
  xColumns: string[],
  yColumns: string[],
  index: number,
): string[] {
  const exclude = new Set(xColumns)
  yColumns.forEach((c, j) => {
    if (j !== index) exclude.add(c)
  })
  return dataset.columns.filter((c) => !exclude.has(c))
}

export function LineChartModal({
  open,
  dataset,
  xColumns,
  yColumns,
  onXColumnsChange,
  onYColumnsChange,
  onClose,
  onClearSession,
}: {
  open: boolean
  dataset: ParsedDataset
  xColumns: string[]
  yColumns: string[]
  onXColumnsChange: (cols: string[]) => void
  onYColumnsChange: (cols: string[]) => void
  onClose: () => void
  onClearSession?: () => void
}) {
  const [localInsight, setLocalInsight] = useState<string | null>(null)

  const multi = useMemo(
    () => buildChartSeriesMulti(dataset, xColumns, yColumns),
    [dataset, xColumns, yColumns],
  )

  const { data, skippedRows, xSortMode, seriesKeys, error } = multi

  const axisKey = `${xColumns.join('\x1e')}|${yColumns.join('\x1e')}`
  useEffect(() => {
    setLocalInsight(null)
  }, [dataset, axisKey])

  const addX = () => {
    if (xColumns.length >= MAX_AXIS_VARIABLES) return
    const used = new Set([...xColumns, ...yColumns])
    const next = firstAvailableColumn(dataset, used)
    if (next) onXColumnsChange([...xColumns, next])
  }

  const addY = () => {
    if (yColumns.length >= MAX_AXIS_VARIABLES) return
    const used = new Set([...xColumns, ...yColumns])
    const next = firstAvailableColumn(dataset, used)
    if (next) onYColumnsChange([...yColumns, next])
  }

  const setXAt = (index: number, col: string) => {
    onXColumnsChange(xColumns.map((c, i) => (i === index ? col : c)))
  }

  const setYAt = (index: number, col: string) => {
    onYColumnsChange(yColumns.map((c, i) => (i === index ? col : c)))
  }

  const removeX = (index: number) => {
    if (xColumns.length <= 1) return
    onXColumnsChange(xColumns.filter((_, i) => i !== index))
  }

  const removeY = (index: number) => {
    if (yColumns.length <= 1) return
    onYColumnsChange(yColumns.filter((_, i) => i !== index))
  }

  if (!open) return null

  const canAddX =
    xColumns.length < MAX_AXIS_VARIABLES &&
    firstAvailableColumn(
      dataset,
      new Set([...xColumns, ...yColumns]),
    ) != null

  const canAddY =
    yColumns.length < MAX_AXIS_VARIABLES &&
    firstAvailableColumn(
      dataset,
      new Set([...xColumns, ...yColumns]),
    ) != null

  const chartReady =
    !error && xColumns.length > 0 && yColumns.length > 0 && data.length > 0

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="chart-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded border border-line bg-panel shadow-xl">
        <div className="flex shrink-0 items-center justify-between border-b border-line px-4 py-3">
          <h2
            id="chart-modal-title"
            className="font-mono text-[12px] text-fg-bright"
          >
            Line chart
          </h2>
          <div className="flex items-center gap-2">
            {onClearSession && (
              <button
                type="button"
                onClick={() => {
                  onClearSession()
                  onClose()
                }}
                className="font-mono text-[11px] text-fg-dim underline decoration-line hover:text-fg"
              >
                clear session
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-line px-2 py-1 font-mono text-[11px] text-fg-dim hover:border-accent/40 hover:text-accent"
            >
              close
            </button>
          </div>
        </div>

        <div className="grid max-h-[40vh] shrink-0 gap-4 overflow-y-auto border-b border-line px-4 py-3 sm:grid-cols-2">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-fg-dim">
                X axis
              </span>
              <button
                type="button"
                onClick={() =>
                  setLocalInsight(
                    buildLocalChartInsight(
                      dataset,
                      xColumns,
                      yColumns,
                      multi,
                    ),
                  )
                }
                disabled={xColumns.length === 0 || yColumns.length === 0}
                className="shrink-0 rounded border border-line bg-input/60 px-2 py-1 font-mono text-[10px] text-fg-bright transition-colors hover:border-accent/45 hover:text-accent disabled:pointer-events-none disabled:opacity-40"
                title="Plain-English read from this chart’s data — no API key"
              >
                Generate analysis
              </button>
            </div>
            {xColumns.map((col, index) => {
              const opts = optionsForX(dataset, xColumns, yColumns, index)
              return (
                <div key={`x-${index}-${col}`} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-mono text-[11px] text-fg-dim">
                      Variable {index + 1}
                    </label>
                    {xColumns.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeX(index)}
                        className="font-mono text-[10px] text-fg-dim underline hover:text-[#a08080]"
                      >
                        remove
                      </button>
                    )}
                  </div>
                  <select
                    value={col}
                    onChange={(e) => setXAt(index, e.target.value)}
                    className="rounded border border-line bg-input px-2 py-1.5 font-mono text-[12px] text-fg-bright outline-none focus:border-accent/50"
                  >
                    {opts.map((c) => (
                      <option key={c} value={c}>
                        {columnLabel(dataset, c)}
                      </option>
                    ))}
                  </select>
                </div>
              )
            })}
            <button
              type="button"
              onClick={addX}
              disabled={!canAddX}
              className="self-start rounded border border-dashed border-line px-2 py-1.5 font-mono text-[11px] text-fg-dim transition-colors hover:border-accent/40 hover:text-accent disabled:pointer-events-none disabled:opacity-35"
            >
              + Add extra X variable
            </button>
          </div>

          <div className="flex flex-col gap-3">
            <span className="font-mono text-[10px] uppercase tracking-wider text-fg-dim">
              Y axis
            </span>
            {yColumns.map((col, index) => {
              const opts = optionsForY(dataset, xColumns, yColumns, index)
              return (
                <div key={`y-${index}-${col}`} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-mono text-[11px] text-fg-dim">
                      Variable {index + 1}
                    </label>
                    {yColumns.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeY(index)}
                        className="font-mono text-[10px] text-fg-dim underline hover:text-[#a08080]"
                      >
                        remove
                      </button>
                    )}
                  </div>
                  <select
                    value={col}
                    onChange={(e) => setYAt(index, e.target.value)}
                    className="rounded border border-line bg-input px-2 py-1.5 font-mono text-[12px] text-fg-bright outline-none focus:border-accent/50"
                  >
                    {opts.map((c) => (
                      <option key={c} value={c}>
                        {columnLabel(dataset, c)}
                      </option>
                    ))}
                  </select>
                </div>
              )
            })}
            <button
              type="button"
              onClick={addY}
              disabled={!canAddY}
              className="self-start rounded border border-dashed border-line px-2 py-1.5 font-mono text-[11px] text-fg-dim transition-colors hover:border-accent/40 hover:text-accent disabled:pointer-events-none disabled:opacity-35"
            >
              + Add extra Y variable
            </button>
          </div>
        </div>

        {localInsight !== null && (
          <div className="shrink-0 border-b border-line bg-input/15 px-4 py-3">
            <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-accent">
              Insight · offline
            </p>
            <div className="max-h-40 overflow-y-auto whitespace-pre-wrap font-mono text-[12px] leading-relaxed text-fg">
              {localInsight}
            </div>
          </div>
        )}

        <p className="shrink-0 border-b border-line px-4 py-2 font-mono text-[10px] text-fg-dim">
          {error ? (
            <span className="text-[#a08080]">{error}</span>
          ) : (
            <>
              X sort: {xSortMode} · {data.length} points · skipped {skippedRows}{' '}
              rows (missing / invalid values)
              {xSortMode === 'string' ? ' · categorical order' : ''}
              {xColumns.length > 1 ? ' · X label = joined variables' : ''}
            </>
          )}
        </p>

        <div className="min-h-[280px] flex-1 p-4">
          {!chartReady ? (
            <p className="font-mono text-[12px] text-fg-dim">
              {error
                ? 'Fix axis selection above.'
                : data.length === 0
                  ? 'No plottable points (check types and missing values).'
                  : 'Select at least one X and one Y variable.'}
            </p>
          ) : (
            <ResponsiveContainer width="100%" height="100%" minHeight={260}>
              <LineChart
                data={data}
                margin={{ top: 8, right: 12, left: 0, bottom: 8 }}
              >
                <CartesianGrid stroke="#26262c" strokeDasharray="4 4" />
                <XAxis
                  dataKey="xLabel"
                  stroke="#6e6e78"
                  tick={{ fill: '#6e6e78', fontSize: 9 }}
                  angle={-30}
                  textAnchor="end"
                  height={72}
                  interval="preserveStartEnd"
                />
                <YAxis
                  stroke="#6e6e78"
                  tick={{ fill: '#6e6e78', fontSize: 10 }}
                  width={44}
                />
                <Tooltip
                  contentStyle={{
                    background: '#0f1012',
                    border: '1px solid #26262c',
                    borderRadius: 4,
                    fontFamily: 'ui-monospace, monospace',
                    fontSize: 11,
                    color: '#d8d8de',
                  }}
                  labelStyle={{ color: '#6b8fa3' }}
                />
                <Legend
                  wrapperStyle={{
                    fontFamily: 'ui-monospace, monospace',
                    fontSize: 10,
                    color: '#6e6e78',
                    paddingTop: 8,
                  }}
                />
                {seriesKeys.map((key, i) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    name={yColumns[i] ?? key}
                    stroke={SERIES_STROKES[i % SERIES_STROKES.length]}
                    strokeWidth={1.5}
                    dot={{ r: 2 }}
                    activeDot={{ r: 4 }}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  )
}
