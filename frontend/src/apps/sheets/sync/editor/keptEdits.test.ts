import { expect, it, vi } from 'vitest'

import { keptCsv } from './keptEdits'

vi.mock('frappe-ui', () => ({ toast: {} }))

it('puts everything that was kept in the file', () => {
  const edits = keptCsv([
    {
      id: 'a',
      at: 1,
      reason: 'lost-edit',
      cells: [{ tab: 'Main', row: 4, col: 2, text: 'say "hi", twice' }],
      objects: [['n', 'comment', { thread: [{ text: 'Check' }] }]],
    },
  ])
  expect(edits.split('\n')).toEqual([
    '"Sheet","Cell","Text"',
    '"Main","C5","say ""hi"", twice"',
    '"","comment","{""thread"":[{""text"":""Check""}]}"',
  ])
})
