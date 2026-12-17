import type { CheerioAPI } from 'cheerio'

import { CARRIED_OVER } from '@/apps/mail/utils/editorColors'

const LOOK: Record<string, [string, string][]> = {
  table: [
    ['border-collapse', 'collapse'],
    ['width', '100%'],
    ['margin', '24px 0'],
  ],
  th: [
    ['border', '1px solid #e2e2e2'],
    ['padding', '8px'],
    ['text-align', 'left'],
    ['background-color', '#f3f3f3'],
  ],
  td: [
    ['border', '1px solid #e2e2e2'],
    ['padding', '8px'],
  ],
}

const declares = (style: string, property: string) =>
  new RegExp(`(^|;)\\s*${property}\\s*:`, 'i').test(style)

const withLook = (style: string, look: [string, string][]) => {
  const missing = look
    .filter(([property]) => !declares(style, property))
    .map(([property, value]) => `${property}: ${value}`)
  if (!missing.length) return style
  return [missing.join('; '), style.replace(/;\s*$/, '')].filter(Boolean).join('; ')
}

/**
 * Draws the tables written in compose the way the compose editor shows them: collapsed cell
 * borders, padded cells and a shaded header row. The editor draws them with its stylesheet, which
 * never leaves the app, so the mail carries the look inline instead.
 * @param $ The outgoing mail. A declaration a table already has, such as a cell colour picked in
 * the editor, is kept, and tables quoted from earlier mail keep their sender's look.
 */
export const drawEditorTables = ($: CheerioAPI) => {
  $('table, th, td').each((_, element) => {
    const part = $(element)
    if (part.closest(CARRIED_OVER).length) return
    const look = LOOK[element.tagName.toLowerCase()]
    if (look) part.attr('style', withLook(part.attr('style') ?? '', look))
  })
}
