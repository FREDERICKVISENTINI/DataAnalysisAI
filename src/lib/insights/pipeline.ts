import type { ParsedDataset } from '../csv'
import type { Finding } from './types'
import {
  detectCategoryDominance,
  detectDuplicateEntityMeasure,
  detectEarlyLateTrend,
  detectMeanMedianSkew,
  detectMissingOnKeyColumns,
  detectSequenceSpike,
  detectSmallSample,
  detectSwimPacingFade,
  detectZOutliers,
  sortFindings,
} from './detectors'

/** Run all lightweight detectors (deterministic, no network). */
export function runInsightPipeline(dataset: ParsedDataset): Finding[] {
  const all: Finding[] = [
    ...detectSmallSample(dataset),
    ...detectMissingOnKeyColumns(dataset),
    ...detectZOutliers(dataset),
    ...detectMeanMedianSkew(dataset),
    ...detectSequenceSpike(dataset),
    ...detectEarlyLateTrend(dataset),
    ...detectCategoryDominance(dataset),
    ...detectSwimPacingFade(dataset),
    ...detectDuplicateEntityMeasure(dataset),
  ]

  const seen = new Set<string>()
  const deduped: Finding[] = []
  for (const f of sortFindings(all)) {
    if (seen.has(f.id)) continue
    seen.add(f.id)
    deduped.push(f)
  }
  return deduped
}
