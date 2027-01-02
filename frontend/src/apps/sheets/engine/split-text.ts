const _SEP_LITERAL = new Map<string, string>(
  Object.entries({
    tab: '\t',
    comma: ',',
    semicolon: ';',
    pipe: '|',
    space: ' ',
    period: '.',
  }),
)

const _AUTO_PRIORITY: readonly string[] = ['tab', 'comma', 'semicolon', 'pipe', 'space']

export function parseRow(text: unknown, separator: string | null | undefined): string[] {
  if (text == null) return ['']
  const s = String(text)
  if (separator === '' || separator == null) return [s]
  if (separator.length === 1) return _parseCsv(s, separator)
  return s.split(separator)
}

function _parseCsv(s: string, sep: string): string[] {
  const out: string[] = []
  let cur = '',
    inQ = false
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i)
    if (inQ) {
      if (c === '"' && s[i + 1] === '"') {
        cur += '"'
        i++
        continue
      }
      if (c === '"') {
        inQ = false
        continue
      }
      cur += c
    } else {
      if (c === '"') {
        inQ = true
        continue
      }
      if (c === sep) {
        out.push(cur)
        cur = ''
        continue
      }
      cur += c
    }
  }
  out.push(cur)
  return out
}

function _scoreSeparator(values: readonly unknown[], sepKey: string): number {
  const lit = _SEP_LITERAL.get(sepKey)
  let extras = 0
  for (const v of values) {
    if (v == null || v === '') continue
    const toks = parseRow(v, lit)
    extras += Math.max(0, toks.length - 1)
  }
  return extras
}

function detectSeparator(values: readonly unknown[]): string | null {
  for (const key of _AUTO_PRIORITY) {
    if (_scoreSeparator(values, key) > 0) return key
  }
  return null
}

export type SeparatorChoice =
  | string
  | { kind: 'custom'; value?: string | null | undefined }
  | null
  | undefined

export function resolveSeparator(
  values: readonly unknown[],
  choice: SeparatorChoice,
): string | null {
  if (choice && typeof choice === 'object' && choice.kind === 'custom') return choice.value || null
  if (choice === 'auto') {
    const key = detectSeparator(values)
    return key ? (_SEP_LITERAL.get(key) ?? null) : null
  }
  return (typeof choice === 'string' && _SEP_LITERAL.get(choice)) || null
}
