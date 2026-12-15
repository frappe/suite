import type { Detector } from './types.js'

interface ParsedTime {
  seconds: number
  hasSec: boolean
  suffix: string | null
  suffixLower: boolean
  padHour: boolean
}

const _PAD2 = (n: number) => String(n).padStart(2, '0')

const RX = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp][Mm]))?$/

function _parse(s: string): ParsedTime | null {
  const m = String(s).match(RX)
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2])
  const sec = m[3] !== undefined ? Number(m[3]) : null
  const sufRaw = m[4] || null
  const suf = sufRaw ? sufRaw.toUpperCase() : null
  if (suf === 'PM' && h < 12) h += 12
  if (suf === 'AM' && h === 12) h = 0
  return {
    seconds: h * 3600 + min * 60 + (sec || 0),
    hasSec: sec !== null,
    suffix: suf,
    suffixLower: sufRaw ? sufRaw.charAt(0) === sufRaw.charAt(0).toLowerCase() : false,
    padHour: (m[1] ?? '').length === 2,
  }
}

function _format(seconds: number, ctx: ParsedTime): string {
  seconds = ((seconds % 86400) + 86400) % 86400
  let h = Math.floor(seconds / 3600)
  const min = Math.floor((seconds % 3600) / 60)
  const sec = seconds % 60
  let suffix = ''
  if (ctx.suffix) {
    const pm = h >= 12
    const h12 = h % 12 === 0 ? 12 : h % 12
    h = h12
    suffix = ' ' + (pm ? (ctx.suffixLower ? 'pm' : 'PM') : ctx.suffixLower ? 'am' : 'AM')
  }
  const hh = !ctx.suffix && ctx.padHour ? _PAD2(h) : String(h)
  const out = ctx.hasSec ? `${hh}:${_PAD2(min)}:${_PAD2(sec)}` : `${hh}:${_PAD2(min)}`
  return out + suffix
}

function _classifyStep(times: readonly ParsedTime[]): { step: number } | null {
  if (times.length === 1) return { step: 3600 }
  const diffs: number[] = []
  for (let i = 1; i < times.length; i++) {
    const current = times[i]
    const previous = times[i - 1]
    if (!current || !previous) throw new Error('Time pattern source is incomplete')
    diffs.push(current.seconds - previous.seconds)
  }
  const step = diffs[0]
  if (!diffs.every((d) => d === step)) return null
  if (step === undefined || step === 0) return null
  return { step }
}

export const timeDetector: Detector = {
  detect(values) {
    const parsed = values.map(_parse)
    if (!parsed.every((t) => t !== null)) return null
    const times = parsed
    const cls = _classifyStep(times)
    if (!cls) return null
    const anchorFwd = times[times.length - 1]
    const anchorBack = times[0]
    if (!anchorFwd || !anchorBack) return null
    return {
      kind: 'time',
      confidence: 0.92,
      next(offset, dir = 1) {
        const a = dir > 0 ? anchorFwd : anchorBack
        return _format(a.seconds + dir * offset * cls.step, a)
      },
    }
  },
}
