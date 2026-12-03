import { expect, it } from 'vitest'

import { formatPainterOps } from './format-painter.js'
import { createFormatsEngine } from './formats.js'

const shown = (f: ReturnType<typeof createFormatsEngine>, id: string) =>
  Object.fromEntries(Object.entries(f.get(id)).filter(([, v]) => v != null))

it('makes the painted cell look like the source, dropping what the source lacks', () => {
  const f = createFormatsEngine()
  f.set('B2', { italic: true, color: 'red' })
  formatPainterOps(f, { bold: true }).cells(['B2', 'C2'], 'Sheet1')
  expect(shown(f, 'B2')).toEqual({ bold: true })
  expect(shown(f, 'C2')).toEqual({ bold: true })
})

it('leaves links where they were', () => {
  const f = createFormatsEngine()
  f.set('B2', { hyperlink: 'https://b.example' })
  formatPainterOps(f, { bold: true, hyperlink: 'https://a.example' }).cells(['B2', 'C2'], 'Sheet1')
  expect(shown(f, 'B2')).toEqual({ bold: true, hyperlink: 'https://b.example' })
  expect(shown(f, 'C2')).toEqual({ bold: true })
})

it('paints a whole column, over the formats of its own cells and of crossing rows', () => {
  const f = createFormatsEngine()
  f.set('B2', { italic: true })
  f.set('B3', { bold: null })
  f.setRow(4, { color: 'red' })
  formatPainterOps(f, { bold: true }).cols([1], 'Sheet1')
  for (const id of ['B1', 'B2', 'B3', 'B5']) expect(shown(f, id)).toEqual({ bold: true })
  expect(shown(f, 'C5')).toEqual({ color: 'red' })
})

it('paints a whole row, over the formats of its own cells and of crossing columns', () => {
  const f = createFormatsEngine()
  f.set('B2', { italic: true })
  f.setCol(2, { color: 'red' })
  formatPainterOps(f, { bold: true }).rows([1], 'Sheet1')
  for (const id of ['A2', 'B2', 'C2']) expect(shown(f, id)).toEqual({ bold: true })
})
