import type { Detector } from './types.js'

type Token =
  { kind: 'lit'; value: string } | { kind: 'num'; value: number; pad: number; raw: string }

const _INT_RX = /\d+/g

function _tokenize(s: string): Token[] {
  const out: Token[] = []
  let last = 0
  let m: RegExpExecArray | null
  _INT_RX.lastIndex = 0
  while ((m = _INT_RX.exec(s)) !== null) {
    if (m.index > last) out.push({ kind: 'lit', value: s.slice(last, m.index) })
    out.push({ kind: 'num', value: +m[0], pad: m[0].length, raw: m[0] })
    last = m.index + m[0].length
  }
  if (last < s.length) out.push({ kind: 'lit', value: s.slice(last) })
  return out
}

function _skeletonMatches(a: readonly Token[], b: readonly Token[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const ta = a[i]
    const tb = b[i]
    if (!ta || !tb) return false
    if (ta.kind !== tb.kind) return false
    if (ta.kind === 'lit' && ta.value !== tb.value) return false
  }
  return true
}

function _stepFor(values: readonly number[]): number | null {
  const step = (values[1] ?? 0) - (values[0] ?? 0)
  for (let i = 2; i < values.length; i++) {
    if ((values[i] ?? 0) - (values[i - 1] ?? 0) !== step) return null
  }
  return step
}

export const textNumberDetector: Detector = {
  detect(values) {
    if (values.length === 0) return null
    const tokens = values.map(_tokenize)
    const head = tokens[0]
    if (!head) return null
    const hasNum = head.some((t) => t.kind === 'num')
    const hasLit = head.some((t) => t.kind === 'lit')
    if (!hasNum || !hasLit) return null
    for (let i = 1; i < tokens.length; i++) {
      const candidate = tokens[i]
      if (!candidate || !_skeletonMatches(head, candidate)) return null
    }
    const numIdx: number[] = []
    for (let i = 0; i < head.length; i++) if (head[i]?.kind === 'num') numIdx.push(i)

    const lastSlot = numIdx[numIdx.length - 1]
    const stepsBySlot: number[] = []
    for (const i of numIdx) {
      const colVals = tokens.map((t) => {
        const token = t[i]
        if (token?.kind !== 'num') throw new Error('Numeric pattern slot is missing')
        return token.value
      })
      const step = colVals.length === 1 ? Number(i === lastSlot) : _stepFor(colVals)
      if (step === null) return null
      stepsBySlot.push(step)
    }
    if (stepsBySlot.every((s) => s === 0)) return null

    const anchorFwd = tokens[tokens.length - 1]
    if (!anchorFwd) return null
    const anchorBack = head

    return {
      kind: 'text-number',
      confidence: 0.8,
      next(offset, dir = 1) {
        const a = dir > 0 ? anchorFwd : anchorBack
        const out: string[] = []
        let slotIdx = 0
        for (const tok of a) {
          if (tok.kind === 'lit') {
            out.push(tok.value)
            continue
          }
          const step = stepsBySlot[slotIdx++] ?? 0
          const nextVal = tok.value + dir * offset * step
          out.push(_padNum(Math.abs(nextVal), tok.pad))
        }
        return out.join('')
      },
    }
  },
}

function _padNum(n: number, pad: number): string {
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  const s = String(abs)
  if (pad <= s.length) return sign + s
  return sign + '0'.repeat(pad - s.length) + s
}
