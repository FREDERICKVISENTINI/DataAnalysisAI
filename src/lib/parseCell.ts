/** Shared numeric / date parsing for charts and analysis. */

export function parseNumberCell(raw: string): number | null {
  const s = String(raw ?? '').trim()
  if (s === '') return null
  const n = Number(s.replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

/** Return UTC ms for sorting / time series, or null if not parseable. */
export function tryParseDateForChart(raw: string): number | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  let t = Date.parse(s)
  if (Number.isFinite(t)) return t

  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(s)
  if (iso) {
    t = Date.UTC(Number(iso[1]), Number(iso[2])! - 1, Number(iso[3]))
    if (Number.isFinite(t)) return t
  }

  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s)
  if (dmy) {
    const a = Number(dmy[1])
    const b = Number(dmy[2])
    let y = Number(dmy[3])
    if (y < 100) y += 2000
    const tryUtc = (month: number, day: number) => {
      const ms = Date.UTC(y, month - 1, day)
      return Number.isFinite(ms) &&
        day >= 1 &&
        day <= 31 &&
        month >= 1 &&
        month <= 12
        ? ms
        : NaN
    }
    const candidates = [tryUtc(b, a), tryUtc(a, b)].filter(Number.isFinite)
    if (candidates.length) return candidates[0]!
  }

  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s)
    const ms = s.length >= 13 ? n : n * 1000
    if (ms > 0 && ms < 4e12) return ms
  }

  return null
}
