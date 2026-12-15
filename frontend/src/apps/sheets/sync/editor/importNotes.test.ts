import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ImportNotes } from '../importWorkbook'
import { closeImportNotes, hasImportChanges, readImportNotes } from './importNotes'

const notes: ImportNotes = {
  source: 'Forecast.xlsx',
  renamed: [['Q1:Q2', 'Q1_Q2']],
  unknown: ['Q1_Q2!A1'],
  unknownCount: 1,
  skipped: 2,
}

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

describe('the notes of an imported sheet', () => {
  beforeEach(() => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
    })
  })

  it('are read from the server', async () => {
    const { page: sheet, sent } = page(json({ notes }))

    expect(await readImportNotes(sheet)).toEqual(notes)
    expect(sent[0]).toContain('node1/sync/import-notes')
  })

  it('are left out when the server has none, refuses, or answers something else', async () => {
    const answers = [
      json({ notes: null }),
      json({ error: 'DriveForbidden' }, 403),
      json({ notes: { ...notes, unknownCount: -1 } }),
      new Error('offline'),
    ]

    const read = await Promise.all(answers.map((answer) => readImportNotes(page(answer).page)))

    expect(read).toEqual([null, null, null, null])
  })

  it('keep the array formulas that came in as values, and only when the server names them', async () => {
    const arrays = { ...notes, arrays: ['Plan!E1'], arrayCount: 1 }
    const read = await Promise.all(
      [arrays, { ...notes, arrays: [7], arrayCount: 1 }].map((sent) =>
        readImportNotes(page(json({ notes: sent })).page),
      ),
    )

    expect(read).toEqual([arrays, notes])
    expect(hasImportChanges({ ...notes, renamed: [], unknownCount: 0, skipped: 0 })).toBe(false)
    expect(hasImportChanges({ ...arrays, renamed: [], unknownCount: 0, skipped: 0 })).toBe(true)
  })

  it('keep where each tab was saved scrolled to, and only the cells they can read', async () => {
    const topLeft = { Q1_Q2: 'A50', Plan: 'nowhere', Other: 7 }
    const { page: sheet } = page(json({ notes: { ...notes, topLeft } }))

    expect(await readImportNotes(sheet)).toEqual({ ...notes, topLeft: { Q1_Q2: 'A50' } })
  })

  it('keep the active cell each tab was saved with, and only the cells they can read', async () => {
    const topLeft = { Q1_Q2: 'A50' }
    const activeCell = { Q1_Q2: 'B52', Plan: 'nowhere' }
    const { page: sheet } = page(json({ notes: { ...notes, topLeft, activeCell } }))

    expect(await readImportNotes(sheet)).toEqual({
      ...notes,
      topLeft,
      activeCell: { Q1_Q2: 'B52' },
    })
  })

  it('tell a banner-worthy change from a scroll place alone', () => {
    const quiet = { ...notes, renamed: [], unknown: [], unknownCount: 0, skipped: 0 }

    expect(hasImportChanges(notes)).toBe(true)
    expect(hasImportChanges({ ...quiet, topLeft: { Sheet: 'A50' } })).toBe(false)
    expect(hasImportChanges({ ...quiet, skipped: 1 })).toBe(true)
  })

  it('stay closed for the person who closed them', async () => {
    closeImportNotes('node1')
    const { page: closed, sent } = page(json({ notes }))
    const other = page(json({ notes })).page

    expect(await readImportNotes(closed)).toBeNull()
    expect(sent).toEqual([])
    expect(await readImportNotes({ ...other, nodeId: 'node2' })).toEqual(notes)
  })
})
