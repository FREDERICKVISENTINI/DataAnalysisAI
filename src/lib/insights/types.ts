export type InsightSeverity = 'info' | 'watch' | 'alert'

export type InsightCategory =
  | 'stat_outlier'
  | 'sequence'
  | 'distribution'
  | 'quality'
  | 'swim_pacing'
  | 'entity'
  | 'trend'
  | 'coverage'

export interface ChartSuggestion {
  xColumn: string
  yColumn: string
}

/** Deterministic auto-analysis artifact — no LLM. */
export interface Finding {
  id: string
  severity: InsightSeverity
  category: InsightCategory
  title: string
  summary: string
  detail: string
  chartSuggestion?: ChartSuggestion
}
