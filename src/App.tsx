import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DatasetPanel } from './components/DatasetPanel'
import { InsightFeed } from './components/InsightFeed'
import { AnalysisModal } from './components/AnalysisModal'
import { LineChartModal } from './components/LineChartModal'
import { PromptBar } from './components/PromptBar'
import { StatusBar } from './components/StatusBar'
import {
  type TerminalLine,
  TerminalPanel,
} from './components/TerminalPanel'
import {
  buildAnomaliesOutput,
  buildEntitiesOutput,
  buildFunnelsOutput,
  buildSchemaOutput,
  buildSummaryOutput,
  buildTimeOutput,
  buildTrendsOutput,
  buildInsightsOutput,
  parseBuiltinCommand,
  reportPrompt,
  type CommandOutputSection,
} from './lib/builtinCommands'
import { generateAnalysisPrompt } from './lib/analysisPrompt'
import { ChatApiError, streamChatAnswer } from './lib/chatApi'
import { defaultChartAxes } from './lib/chartSeries'
import { parseCsvFile, type ParsedDataset } from './lib/csv'
import { buildDatasetContext } from './lib/datasetContext'
import { runInsightPipeline } from './lib/insights'

type AppStatus =
  | { message: string; variant: 'success' | 'error' | 'info' }
  | null

function line(text: string, kind?: TerminalLine['kind']): TerminalLine {
  return { id: crypto.randomUUID(), text, kind }
}

const STAGE_MS = 70

function sleep(ms: number) {
  return new Promise<void>((r) => setTimeout(r, ms))
}

function appendSections(
  append: (next: TerminalLine[]) => void,
  sections: CommandOutputSection[],
) {
  for (const s of sections) {
    append([line(`── ${s.heading} ──`, 'muted')])
    for (const ln of s.lines) {
      append([line(ln, 'answer')])
    }
  }
}

export default function App() {
  const [dataset, setDataset] = useState<ParsedDataset | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [fileSize, setFileSize] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [answering, setAnswering] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [streamingText, setStreamingText] = useState<string | null>(null)
  const [lines, setLines] = useState<TerminalLine[]>(() => [
    line('data analyst shell · ready', 'system'),
    line(
      'load a CSV, then ask a question or try: /schema · /summary · /insights · /entities · /time · /funnels · /anomalies · /trends · /chart · /line · /report',
      'muted',
    ),
  ])
  const [status, setStatus] = useState<AppStatus>(null)
  const [chartSessionActive, setChartSessionActive] = useState(false)
  const [chartModalOpen, setChartModalOpen] = useState(false)
  const [chartXColumns, setChartXColumns] = useState<string[]>([])
  const [chartYColumns, setChartYColumns] = useState<string[]>([])
  const [analysisOpen, setAnalysisOpen] = useState(false)
  const [analysisLoading, setAnalysisLoading] = useState(false)
  const [analysisText, setAnalysisText] = useState('')
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const analysisInFlight = useRef(false)

  const findings = useMemo(
    () => (dataset ? runInsightPipeline(dataset) : []),
    [dataset],
  )

  useEffect(() => {
    if (!status) return
    const ms = status.variant === 'error' ? 14000 : 7000
    const t = window.setTimeout(() => setStatus(null), ms)
    return () => window.clearTimeout(t)
  }, [status])

  const appendLines = useCallback((next: TerminalLine[]) => {
    setLines((prev) => [...prev, ...next])
  }, [])

  const handleFile = useCallback(
    async (file: File) => {
      if (!file.name.toLowerCase().endsWith('.csv')) {
        appendLines([line(`ignored: ${file.name} (not .csv)`, 'error')])
        setStatus({
          message: `Not a CSV file — skipped “${file.name}”`,
          variant: 'error',
        })
        return
      }

      setBusy(true)
      setFileName(file.name)
      setFileSize(file.size)
      appendLines([line(`reading ${file.name}…`, 'system')])

      try {
        const parsed = await parseCsvFile(file)
        setChartSessionActive(false)
        setChartModalOpen(false)
        setChartXColumns([])
        setChartYColumns([])
        setDataset(parsed)
        const s = parsed.summary
        const hints: string[] = []
        if (s.candidateEntityKeys.length)
          hints.push(`entities: ${s.candidateEntityKeys.join(', ')}`)
        if (s.candidateTimeColumns.length)
          hints.push(`time: ${s.candidateTimeColumns.join(', ')}`)
        if (s.candidateMeasures.length)
          hints.push(`measures: ${s.candidateMeasures.slice(0, 4).join(', ')}`)
        appendLines([
          line(
            `loaded ${parsed.rowCount} × ${parsed.columns.length} · ${s.columns.map((p) => p.kind).join(' ')}`,
            'system',
          ),
          ...(hints.length ? [line(hints.join(' · '), 'muted')] : []),
        ])
        setStatus({
          message: `Loaded ${parsed.rowCount} rows · ${parsed.columns.length} columns`,
          variant: 'success',
        })
      } catch (err) {
        setDataset(null)
        setChartSessionActive(false)
        setChartModalOpen(false)
        setChartXColumns([])
        setChartYColumns([])
        const msg = err instanceof Error ? err.message : String(err)
        appendLines([line(`parse error: ${msg}`, 'error')])
        setStatus({ message: `Parse failed: ${msg}`, variant: 'error' })
      } finally {
        setBusy(false)
      }
    },
    [appendLines],
  )

  const runGenerateAnalysis = useCallback(async () => {
    if (!dataset || busy || answering || analysisInFlight.current) return
    analysisInFlight.current = true
    setAnalysisOpen(true)
    setAnalysisLoading(true)
    setAnalysisText('')
    setAnalysisError(null)
    try {
      const context = buildDatasetContext(dataset)
      let acc = ''
      await streamChatAnswer(
        generateAnalysisPrompt(),
        context,
        (chunk) => {
          acc += chunk
          setAnalysisText(acc)
        },
      )
      if (!acc.trim()) {
        setAnalysisError('No analysis returned. Try again or check your API key.')
      }
    } catch (err) {
      const msg =
        err instanceof ChatApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : String(err)
      setAnalysisError(msg)
      setAnalysisText('')
    } finally {
      analysisInFlight.current = false
      setAnalysisLoading(false)
    }
  }, [dataset, busy, answering])

  const runModelWithContext = useCallback(
    async (question: string, ds: ParsedDataset) => {
      appendLines([line('> parsing schema', 'muted')])
      await sleep(STAGE_MS)
      appendLines([line('> computing summaries', 'muted')])
      const context = buildDatasetContext(ds)
      await sleep(STAGE_MS)
      appendLines([line('> querying model', 'muted')])

      let acc = ''
      await streamChatAnswer(
        question,
        context,
        (chunk) => {
          acc += chunk
          setStreamingText(acc)
        },
        () => {
          appendLines([line('> generating answer', 'muted')])
        },
      )

      setStreamingText(null)
      appendLines([line(acc.trim() || '(empty reply)', 'answer')])
    },
    [appendLines],
  )

  const handlePromptSubmit = useCallback(async () => {
    const text = prompt.trim()
    if (!text || answering) return

    if (!dataset) {
      appendLines([
        line(`› ${text}`, 'user'),
        line('no dataset loaded — upload a CSV first', 'error'),
      ])
      setStatus({
        message: 'No dataset loaded — upload a CSV first',
        variant: 'error',
      })
      setPrompt('')
      return
    }

    setPrompt('')
    appendLines([line(`› ${text}`, 'user')])
    setAnswering(true)
    setStreamingText(null)

    const cmd = parseBuiltinCommand(text)

    try {
      if (cmd === 'schema') {
        appendLines([line('> building schema', 'muted')])
        await sleep(STAGE_MS)
        const sections = buildSchemaOutput(dataset, fileName)
        appendSections(appendLines, sections)
        setStatus({ message: '/schema complete — see output panel', variant: 'success' })
      } else if (cmd === 'summary') {
        appendLines([line('> computing summaries', 'muted')])
        await sleep(STAGE_MS)
        appendLines([line('> compiling summary', 'muted')])
        await sleep(STAGE_MS)
        const ctx = buildDatasetContext(dataset)
        const sections = buildSummaryOutput(dataset, ctx)
        appendSections(appendLines, sections)
        setStatus({ message: '/summary complete — see output panel', variant: 'success' })
      } else if (cmd === 'anomalies') {
        appendLines([line('> scanning for anomalies', 'muted')])
        await sleep(STAGE_MS)
        const sections = buildAnomaliesOutput(dataset)
        appendSections(appendLines, sections)
        setStatus({ message: '/anomalies complete — see output panel', variant: 'success' })
      } else if (cmd === 'trends') {
        appendLines([line('> analysing trends', 'muted')])
        await sleep(STAGE_MS)
        const sections = buildTrendsOutput(dataset)
        appendSections(appendLines, sections)
        setStatus({ message: '/trends complete — see output panel', variant: 'success' })
      } else if (cmd === 'entities') {
        appendLines([line('> detecting entity keys', 'muted')])
        await sleep(STAGE_MS)
        const sections = buildEntitiesOutput(dataset)
        appendSections(appendLines, sections)
        setStatus({ message: '/entities complete — see output panel', variant: 'success' })
      } else if (cmd === 'time') {
        appendLines([line('> analysing time columns', 'muted')])
        await sleep(STAGE_MS)
        const sections = buildTimeOutput(dataset)
        appendSections(appendLines, sections)
        setStatus({ message: '/time complete — see output panel', variant: 'success' })
      } else if (cmd === 'funnels') {
        appendLines([line('> detecting funnel columns', 'muted')])
        await sleep(STAGE_MS)
        const sections = buildFunnelsOutput(dataset)
        appendSections(appendLines, sections)
        setStatus({ message: '/funnels complete — see output panel', variant: 'success' })
      } else if (cmd === 'insights') {
        appendLines([line('> running auto insight pipeline', 'muted')])
        await sleep(STAGE_MS)
        const sections = buildInsightsOutput(dataset)
        appendSections(appendLines, sections)
        setStatus({
          message: '/insights complete — see output + Auto insights panel',
          variant: 'success',
        })
      } else if (cmd === 'chart' || cmd === 'line') {
        appendLines([line('> preparing chart session', 'muted')])
        await sleep(STAGE_MS)
        if (dataset.columns.length < 2) {
          appendLines([
            line('at least two columns required for X/Y line chart', 'error'),
          ])
          setStatus({
            message: 'Need ≥2 columns to plot a chart',
            variant: 'error',
          })
        } else {
          const axes = defaultChartAxes(dataset)
          if (!axes) {
            appendLines([line('could not infer default X/Y axes', 'error')])
            setStatus({
              message: 'Could not set default chart axes',
              variant: 'error',
            })
          } else {
            setChartXColumns(axes.x)
            setChartYColumns(axes.y)
            setChartSessionActive(true)
            setChartModalOpen(false)
            appendLines([
              line(
                `chart session started · X: ${axes.x.join(', ')} · Y: ${axes.y.join(', ')}`,
                'muted',
              ),
              line('', 'chart_cta'),
            ])
            setStatus({
              message: 'Chart ready — use Open chart below or in header',
              variant: 'success',
            })
          }
        }
      } else if (cmd === 'report') {
        await runModelWithContext(reportPrompt(), dataset)
        setStatus({ message: '/report finished — response in output', variant: 'success' })
      } else {
        await runModelWithContext(text, dataset)
        setStatus({ message: 'Model reply complete', variant: 'success' })
      }
    } catch (err) {
      setStreamingText(null)
      const msg =
        err instanceof ChatApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : String(err)
      appendLines([line(msg, 'error')])
      setStatus({ message: msg, variant: 'error' })
    } finally {
      setAnswering(false)
    }
  }, [
    prompt,
    dataset,
    answering,
    appendLines,
    fileName,
    runModelWithContext,
  ])

  const locked = busy || answering

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface font-mono text-[13px] text-fg">
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void runGenerateAnalysis()
            }}
            disabled={!dataset || analysisLoading || busy || answering}
            title={
              !dataset ? 'Load a CSV first' : 'Plain-English insight from the current dataset'
            }
            className="shrink-0 rounded border border-line bg-input/50 px-2 py-1 font-mono text-[10px] text-fg-bright transition-colors hover:border-accent/45 hover:text-accent disabled:pointer-events-none disabled:opacity-40"
          >
            Generate Analysis
          </button>
          <span className="text-[12px] tracking-tight text-fg-bright">
            Data Analyst
          </span>
          {chartSessionActive &&
            chartXColumns.length > 0 &&
            chartYColumns.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setChartModalOpen(true)}
                className="shrink-0 rounded border border-line px-2 py-0.5 font-mono text-[10px] text-accent transition-colors hover:border-accent/60"
              >
                Open chart
              </button>
              <button
                type="button"
                onClick={() => {
                  setChartSessionActive(false)
                  setChartModalOpen(false)
                  setChartXColumns([])
                  setChartYColumns([])
                }}
                className="shrink-0 font-mono text-[10px] text-fg-dim underline decoration-line hover:text-fg"
              >
                Clear chart
              </button>
            </>
          )}
        </div>
        <span className="shrink-0 text-[10px] uppercase tracking-widest text-fg-dim">
          local · csv
        </span>
      </header>

      <PromptBar
        value={prompt}
        onChange={setPrompt}
        onSubmit={() => {
          void handlePromptSubmit()
        }}
        disabled={locked}
      />

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <div className="flex min-h-[42vh] min-w-0 flex-[0_0_44%] flex-col overflow-hidden border-b border-line md:border-b-0 md:border-r">
          <div className="flex min-h-[36vh] flex-[1_1_55%] flex-col overflow-hidden md:min-h-0">
            <DatasetPanel
              fileName={fileName}
              fileSize={fileSize}
              dataset={dataset}
              onFile={handleFile}
              busy={busy}
            />
          </div>
          {dataset && (
            <div className="flex min-h-[26vh] flex-[1_1_45%] flex-col border-t border-line md:min-h-0">
              <InsightFeed
                findings={findings}
                onChartSuggestion={(xCol, yCol) => {
                  setChartXColumns([xCol])
                  setChartYColumns([yCol])
                  setChartSessionActive(true)
                  setChartModalOpen(true)
                  appendLines([
                    line(
                      `chart from insight · X: ${xCol} · Y: ${yCol}`,
                      'muted',
                    ),
                  ])
                  setStatus({
                    message: 'Chart opened from insight suggestion',
                    variant: 'success',
                  })
                }}
              />
            </div>
          )}
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <TerminalPanel
            lines={lines}
            streamingText={streamingText}
            chartOpenEnabled={
              chartSessionActive &&
              chartXColumns.length > 0 &&
              chartYColumns.length > 0
            }
            onOpenChart={() => setChartModalOpen(true)}
          />
        </div>
      </div>

      <StatusBar
        message={status?.message ?? null}
        variant={status === null ? 'idle' : status.variant}
      />

      <AnalysisModal
        open={analysisOpen}
        loading={analysisLoading}
        text={analysisText}
        error={analysisError}
        onClose={() => setAnalysisOpen(false)}
      />

      {dataset &&
        chartSessionActive &&
        chartXColumns.length > 0 &&
        chartYColumns.length > 0 && (
        <LineChartModal
          open={chartModalOpen}
          dataset={dataset}
          xColumns={chartXColumns}
          yColumns={chartYColumns}
          onXColumnsChange={setChartXColumns}
          onYColumnsChange={setChartYColumns}
          onClose={() => setChartModalOpen(false)}
          onClearSession={() => {
            setChartSessionActive(false)
            setChartModalOpen(false)
            setChartXColumns([])
            setChartYColumns([])
          }}
        />
      )}
    </div>
  )
}
