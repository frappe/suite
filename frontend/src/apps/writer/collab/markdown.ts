import TurndownService from 'turndown'

function tableRule(turndown: TurndownService): void {
  const cells = (tr: HTMLTableRowElement): string[] =>
    [...tr.cells].flatMap((node) => {
      const text = turndown
        .turndown(node)
        .trim()
        .replace(/\n{2,}/g, '<br>')
        .replace(/\n/g, ' ')
      return [text.replace(/\|/g, '\\|'), ...Array<string>(Math.max(0, node.colSpan - 1)).fill('')]
    })
  const line = (row: string[]): string => `| ${row.join(' | ')} |`
  turndown.addRule('table', {
    filter: 'table',
    replacement: (_content, node) => {
      if (!(node instanceof HTMLTableElement)) return _content
      const rows = [...node.rows].map(cells)
      const heading = rows.shift()
      if (!heading) return ''
      const divider = heading.map(() => '---')
      return `\n\n${[heading, divider, ...rows].map(line).join('\n')}\n\n`
    },
  })
  turndown.addRule('tableCell', {
    filter: ['th', 'td', 'tr', 'thead', 'tbody'],
    replacement: (content) => content,
  })
}

export function markdownOf(body: HTMLElement): string {
  const turndown = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
  })
  tableRule(turndown)
  return turndown.turndown(body)
}
