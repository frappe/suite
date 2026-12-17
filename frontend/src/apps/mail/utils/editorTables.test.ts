import * as cheerio from 'cheerio'
import { describe, expect, it } from 'vitest'

import { drawEditorTables } from '@/apps/mail/utils/editorTables'

const outbound = (html: string) => {
  const $ = cheerio.load(html)
  drawEditorTables($)
  return $
}

const TABLE =
  '<table style="min-width: 50px;"><tbody>' +
  '<tr><th colspan="1" rowspan="1"><div>Node</div></th><th><div>Disks</div></th></tr>' +
  '<tr><td><div>SSD-01</div></td><td><div>4</div></td></tr>' +
  '</tbody></table>'

describe('a table written in compose', () => {
  it('goes out with the borders, padding and header row the editor shows', () => {
    const $ = outbound(`<div>Hi,</div>${TABLE}`)

    expect($('table').attr('style')).toContain('border-collapse: collapse')
    expect($('table').attr('style')).toContain('min-width: 50px')
    $('th, td').each((_, cell) => {
      expect($(cell).attr('style')).toContain('border: 1px solid #e2e2e2')
      expect($(cell).attr('style')).toContain('padding: 8px')
    })
    expect($('th').first().attr('style')).toContain('background-color: #f3f3f3')
    expect($('td').first().attr('style')).not.toContain('background-color')
  })

  it('keeps a cell colour picked in the editor', () => {
    const $ = outbound(
      '<table><tbody><tr><th style="background-color: #fef08a">Total</th></tr></tbody></table>',
    )

    expect($('th').attr('style')).toContain('background-color: #fef08a')
    expect($('th').attr('style')).not.toContain('#f3f3f3')
  })

  it('leaves a table quoted from an earlier mail as its sender drew it', () => {
    const quoted = `<div class="frappe_mail_quote"><blockquote>${TABLE}</blockquote></div>`

    expect(outbound(quoted)('body').html()).toBe(quoted)
  })
})
