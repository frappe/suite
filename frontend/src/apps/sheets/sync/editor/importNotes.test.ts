import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ImportNotes } from '../importWorkbook'
import {
  closeImportNotes,
  importDescription,
  isImportNotesClosed,
  readImportNotes,
} from './importNotes'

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

  it('say what did not come across, in the words of the old banner', () => {
    expect(importDescription(notes)).toBe(
      'Formulas that use functions Sheets does not have show #NAME?: Q1_Q2!A1. ' +
        'Sheet names that are not allowed were changed: Q1:Q2 → Q1_Q2. ' +
        '2 cells outside the grid were left out.',
    )
    expect(importDescription({ ...notes, renamed: [], skipped: 0, unknownCount: 7 })).toBe(
      '7 formulas use functions Sheets does not have and show #NAME?: Q1_Q2!A1 and 6 more.',
    )
  })

  it('stay closed for the person who closed them', () => {
    closeImportNotes('node1')

    expect([isImportNotesClosed('node1'), isImportNotesClosed('node2')]).toEqual([true, false])
  })
})
