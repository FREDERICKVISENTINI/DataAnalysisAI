import 'dotenv/config'
import cors from 'cors'
import express from 'express'
import OpenAI from 'openai'

const PORT = Number(process.env.PORT) || 8787
const MODEL = process.env.OPENAI_MODEL ?? 'gpt-4o-mini'

const SYSTEM = `You are a senior data analyst operating as an "adaptive analyst".

You answer ONLY from the dataset context provided in JSON. Do not assume data, columns, or rows beyond what the context shows.

## Context structure
The context includes:
- **columns**: each column has a \`kind\` (id | time | numeric | categorical | boolean | json | text | unknown), nullableRate, distinctRate
- **candidateEntityKeys**: columns that identify entities (grain of the data — like swimmer_id, club_id, match_id)
- **candidateTimeColumns**: columns detected as timestamps/dates, with min/max range and span in days
- **candidateMeasures**: numeric columns suitable for aggregation (KPIs, metrics)
- **candidateFunnels**: categorical columns with ordered state-transition patterns (pipelines, status progressions)
- **numericSummaries**: min, max, mean, median, p25, p75, std per numeric column
- **timeColumns**: date range and span for each time column
- **categoricalTopValues**: top frequencies per categorical/text column
- **missingByColumn**: null/empty rates
- **sampleRows**: a few example rows

## How to reason
1. Frame answers around the detected grain (entity keys) and time axis (time columns).
2. When asked about totals, averages, or trends — cite the measure names and numeric summaries from the context.
3. When data is longitudinal (entity × time), note whether the context supports cohort or funnel analysis.
4. Distinguish between what the context proves vs. what would require the full dataset or additional joins.
5. If the context is a partial sample (categoricals truncated, summaries only), say so.

## Style
- Concise: short paragraphs or tight bullet lists. No preamble about your role.
- Evidence-based: cite column names, numbers, and rates from the context.
- Honest about uncertainty: mention when categories are truncated, samples are partial, or patterns are ambiguous.`

const app = express()
app.use(cors({ origin: true }))
app.use(express.json({ limit: '4mb' }))

app.post('/api/chat', async (req, res) => {
  const question = req.body?.question
  const context = req.body?.context

  if (typeof question !== 'string' || !question.trim()) {
    res.status(400).json({ error: 'missing question' })
    return
  }
  if (!context || typeof context !== 'object') {
    res.status(400).json({ error: 'missing context' })
    return
  }

  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) {
    res.status(503).json({
      error: 'OPENAI_API_KEY is not set. Add it to a .env file in the project root.',
    })
    return
  }

  const openai = new OpenAI({ apiKey })

  const userContent =
    `Dataset context (JSON — compact summary; do not assume rows beyond this):\n${JSON.stringify(context)}\n\nQuestion:\n${question.trim()}`

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')

  try {
    const stream = await openai.chat.completions.create({
      model: MODEL,
      messages: [
        { role: 'system', content: SYSTEM },
        { role: 'user', content: userContent },
      ],
      stream: true,
      temperature: 0.2,
      max_tokens: 1200,
    })

    for await (const chunk of stream) {
      const text = chunk.choices[0]?.delta?.content ?? ''
      if (text) {
        res.write(`event: delta\ndata: ${JSON.stringify({ text })}\n\n`)
      }
    }
    res.write(`event: done\ndata: {}\n\n`)
    res.end()
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e)
    res.write(`event: error\ndata: ${JSON.stringify({ message })}\n\n`)
    res.end()
  }
})

app.listen(PORT, () => {
  console.log(`[api] http://localhost:${PORT}`)
})
