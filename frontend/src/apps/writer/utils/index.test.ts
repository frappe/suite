import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { printDoc } from '@/apps/writer/utils'

function printPage(settings: Record<string, unknown>) {
  printDoc('<p>Body</p>', settings)
  const frame = document.querySelector<HTMLIFrameElement>('#el-tiptap-iframe')
  return frame!.contentDocument!
}

function textStyle(page: Document) {
  return page.querySelector('.writer-text')?.getAttribute('style') ?? ''
}

function pageStyle(page: Document) {
  const styles = Array.from(page.querySelectorAll('style'), (style) => style.textContent)
  return styles.find((css) => css.includes('@page')) ?? ''
}

describe('printDoc', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    document.body.replaceChildren()
    vi.useRealTimers()
  })

  it('prints header and footer text and the document text sizes', () => {
    const page = printPage({
      print_header_left: 'Quarterly report',
      print_header_right: 'Say "hi" \\ bye',
      print_footer_left: 'Draft',
      font_size: 18,
      paragraph_spacing_after: 6,
    })
    const css = pageStyle(page)

    expect(css).toContain('content: "Quarterly report"')
    expect(css).toContain('content: "Say \\"hi\\" \\\\ bye"')
    expect(css).toContain('content: "Draft"')
    expect(textStyle(page)).toContain('--editor-font-size: 18px')
    expect(textStyle(page)).toContain('--paragraph-spacing-after: 6px')
  })

  it('prints odd setting values as plain settings', () => {
    const page = printPage({
      print_header_left: '"}</style><b>Header note</b>',
      font_size: "15px'><i>Big</i>",
      paragraph_spacing_before: '1px; color: red',
    })

    expect(page.querySelectorAll('b')).toHaveLength(0)
    expect(pageStyle(page)).toMatch(/Header note[\s\S]*@bottom-right/)
    expect(page.querySelectorAll('i')).toHaveLength(0)
    expect(textStyle(page)).toContain('--editor-font-size: 15px;')
    expect(textStyle(page)).toContain('--paragraph-spacing-before: 0px;')
    expect(textStyle(page)).not.toContain('color: red')
  })
})
