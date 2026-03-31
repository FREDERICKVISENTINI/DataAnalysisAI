import type { DatasetContextPayload } from './datasetContext'

export class ChatApiError extends Error {
  status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'ChatApiError'
    this.status = status
  }
}

/**
 * POST /api/chat and stream assistant text via SSE (`event: delta` / `error`).
 */
export async function streamChatAnswer(
  question: string,
  context: DatasetContextPayload,
  onDelta: (chunk: string) => void,
  onStreamStart?: () => void,
): Promise<void> {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, context }),
  })

  const ct = res.headers.get('content-type') ?? ''

  if (!res.ok) {
    if (ct.includes('application/json')) {
      const j = (await res.json()) as { error?: string }
      throw new ChatApiError(j.error ?? res.statusText, res.status)
    }
    throw new ChatApiError(res.statusText || 'request failed', res.status)
  }

  if (!ct.includes('text/event-stream')) {
    throw new ChatApiError('unexpected response')
  }

  onStreamStart?.()

  const reader = res.body?.getReader()
  if (!reader) throw new ChatApiError('no response body')

  const dec = new TextDecoder()
  let buffer = ''

  const processBlock = (block: string) => {
    if (!block.trim()) return
    let event = 'message'
    const dataLines: string[] = []
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
    const data = dataLines.join('\n')
    if (!data) return

    if (event === 'delta') {
      try {
        const j = JSON.parse(data) as { text?: string }
        if (j.text) onDelta(j.text)
      } catch {
        /* ignore malformed chunk */
      }
      return
    }

    if (event === 'error') {
      try {
        const j = JSON.parse(data) as { message?: string }
        throw new ChatApiError(j.message ?? 'stream error')
      } catch (e) {
        if (e instanceof ChatApiError) throw e
        throw new ChatApiError('stream error')
      }
    }
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += dec.decode(value, { stream: true })
    let idx: number
    while ((idx = buffer.indexOf('\n\n')) >= 0) {
      const block = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 2)
      processBlock(block)
    }
  }
  if (buffer.trim()) processBlock(buffer)
}
