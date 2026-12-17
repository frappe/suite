import type { CheerioAPI } from 'cheerio'

const TEXT_COLORS = new Map<string, string>([
  ['black', '#000000'],
  ['red', '#dc2626'],
  ['blue', '#1579D0'],
  ['green', '#16a34a'],
  ['yellow', '#ca8a04'],
  ['orange', '#ea580c'],
  ['purple', '#9333ea'],
  ['pink', '#db2777'],
  ['gray', '#6b7280'],
  ['indigo', '#4f46e5'],
  ['teal', '#0d9488'],
  ['cyan', '#06b6d4'],
])

const HIGHLIGHT_COLORS = new Map<string, string>([
  ['red', '#fecaca'],
  ['blue', '#bfdbfe'],
  ['green', '#bbf7d0'],
  ['yellow', '#fef08a'],
  ['orange', '#fed7aa'],
  ['purple', '#e9d5ff'],
  ['pink', '#fbcfe8'],
  ['gray', '#e5e7eb'],
  ['indigo', '#c7d2fe'],
  ['teal', '#99f6e4'],
  ['cyan', '#a5f3fc'],
])

const PROSE_COLOR_VAR = /var\(--prose-(color|highlight)-([a-z]+)\)/g

const resolveColorVariables = (style: string) =>
  style.replace(PROSE_COLOR_VAR, (variable, kind: string, name: string) => {
    const palette = kind === 'color' ? TEXT_COLORS : HIGHLIGHT_COLORS
    return palette.get(name) ?? variable
  })

export const CARRIED_OVER = '.frappe_mail_quote, .frappe_mail_fwd, .gmail_quote'

const keepTextColorThroughHighlights = ($: CheerioAPI) => {
  $('mark').each((_, element) => {
    const mark = $(element)
    if (mark.closest(CARRIED_OVER).length) return

    const style = mark.attr('style') ?? ''
    if (/(^|;)\s*color\s*:/.test(style)) return

    mark.attr('style', style ? `${style.replace(/;\s*$/, '')}; color: inherit` : 'color: inherit')
  })
}

export const preserveEditorColors = ($: CheerioAPI) => {
  $('[style]').each((_, element) => {
    const styled = $(element)
    styled.attr('style', resolveColorVariables(styled.attr('style')!))
  })

  keepTextColorThroughHighlights($)
}
