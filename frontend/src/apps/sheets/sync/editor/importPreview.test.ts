import { describe, expect, it, vi } from 'vitest'

import { previewIn, readImportPreview } from './importPreview'

function page(answer: Response | Error) {
  const sent: string[] = []
  const fetch = vi.fn(async (url: string) => {
    sent.push(url)
    if (answer instanceof Error) throw answer
    return answer.clone()
  })
  return { sent, page: { nodeId: 'node1', credentials: { context: {}, fetch } } }
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('the preview of a sheet being prepared', () => {
  it('is read from the server as cells by tab', async () => {
    const preview = {
      tabs: [
        { name: 'Costs', rows: { '0': ['Name', 'Cost'], '1': ['Rent', '5'] } },
        { name: 'Notes', rows: { '2': [null, "'007"] } },
      ],
    }
    const { page: sheet, sent } = page(json({ preview }))

    expect(await readImportPreview(sheet)).toEqual([
      { name: 'Costs', cells: { A1: 'Name', B1: 'Cost', A2: 'Rent', B2: '5' } },
      { name: 'Notes', cells: { B3: "'007" } },
    ])
    expect(sent[0]).toContain('node1/sync/preview')
  })

  it('is empty once the sheet is live, refused, or unreachable', async () => {
    expect(await readImportPreview(page(json({ preview: null })).page)).toEqual([])
    expect(await readImportPreview(page(json({ collab: 'not_found' }, 404)).page)).toEqual([])
    expect(await readImportPreview(page(new TypeError('offline')).page)).toEqual([])
  })

  it('leaves out tabs and rows it cannot read', () => {
    const tabs = [
      { name: '', rows: {} },
      { name: 'Kept', rows: { x: ['bad row'], '3': 'not a list', '4': [1, true, 'ok'] } },
      'not a tab',
    ]

    expect(previewIn({ preview: { tabs } })).toEqual([{ name: 'Kept', cells: { C5: 'ok' } }])
  })

  it('names each tab as the live sheet will, so the tab picked stays picked (L-55)', () => {
    const tabs = ['Q1:Q2', 'Plan', 'plan', 'Q1_Q2'].map((name) => ({ name, rows: {} }))

    expect(previewIn({ preview: { tabs } }).map((tab) => tab.name)).toEqual([
      'Q1_Q2 (2)',
      'Plan',
      'plan (2)',
      'Q1_Q2',
    ])
  })
})
