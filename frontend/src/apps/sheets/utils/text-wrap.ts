import { DEFAULT_FONT_SIZE } from '../core/view-model.js'

export type WrapMode = 'overflow' | 'clip' | 'wrap'

interface WrapFormat {
  textWrap?: string | undefined
  wrapText?: boolean | undefined
  fontSize?: number | undefined
}

export const WRAP_MODES: readonly WrapMode[] = ['overflow', 'clip', 'wrap']

function _isWrapMode(v: unknown): v is WrapMode {
  return WRAP_MODES.some((mode) => mode === v)
}

export function getTextWrap(fmt: WrapFormat | null | undefined): WrapMode {
  if (!fmt) return 'overflow'
  if (_isWrapMode(fmt.textWrap)) return fmt.textWrap
  if (fmt.wrapText === true) return 'wrap'
  return 'overflow'
}

export function isWrapText(fmt: WrapFormat | null | undefined): boolean {
  return getTextWrap(fmt) === 'wrap'
}

export function lineHeightFor(fmt: WrapFormat | null | undefined): number {
  return Math.round((fmt?.fontSize || DEFAULT_FONT_SIZE) * 1.25)
}

export function wrapLines(val: unknown, maxW: number, measure: (text: string) => number): string[] {
  return String(val)
    .split('\n')
    .flatMap((par) => _wrapParagraph(par, maxW, measure))
}

function _wrapParagraph(par: string, maxW: number, measure: (text: string) => number): string[] {
  const tokens = par.split(/(\s+)/)
  const lines: string[] = []
  let line = ''
  for (const tok of tokens) {
    if (!tok) continue
    if (measure(line + tok) <= maxW) {
      line += tok
      continue
    }
    if (/^\s+$/.test(tok)) {
      if (line.trim()) lines.push(line.trimEnd())
      line = ''
      continue
    }
    if (line.trim()) {
      lines.push(line.trimEnd())
      line = ''
      if (measure(tok) <= maxW) {
        line = tok
        continue
      }
    }
    for (const ch of tok) {
      if (line && measure(line + ch) > maxW) {
        lines.push(line.trimEnd())
        line = ch
      } else {
        line += ch
      }
    }
  }
  if (line.trim()) lines.push(line.trimEnd())
  return lines.length ? lines : ['']
}
