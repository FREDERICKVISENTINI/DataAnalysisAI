/**
 * One-shot prompt for the “Generate Analysis” insight layer.
 * Context is supplied separately as JSON (buildDatasetContext).
 */
export function generateAnalysisPrompt(): string {
  return `You are writing a short briefing for a swim coach, club lead, or federation analyst who just loaded this dataset.

Use ONLY the JSON context (summaries, tops, sample rows, entity/time/measure hints). Do not invent numbers or categories that are not implied there.

Write in plain English — conversational, confident, no report boilerplate. Keep it sharp: about 200–320 words unless the data is very thin.

Cover these in order (use short headings or bold labels if helpful):

1. **Patterns** — What’s going up, down, or stable? (participation, progression, performance, engagement, spend — only what the columns actually support.)
2. **Outliers** — A few unusual values or segments and what they might mean in practice (without claiming certainty).
3. **Comparisons** — Strongest vs weakest areas, cohorts, or categories the data can actually contrast.
4. **Risks** — Drop-offs, disengagement signals, data gaps, or things that could bite if ignored.
5. **Opportunities** — Where to double down (high performers, growth pockets, quick wins).

Prioritise decisions: what to watch, what to test, what to fix. If the context is too thin for a section, say so in one line and move on.`
}
