import { fromPartial } from '@total-typescript/shoehorn'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { applyNumberFmt } from '../utils/format-number'
import { createClipboard, type ClipboardDeps } from './clipboard'
import { createFormatsEngine } from './formats'

class IndianDefault extends Intl.NumberFormat {
  constructor(locale?: string | string[], options?: Intl.NumberFormatOptions) {
    super(locale ?? 'en-IN', options)
  }
}

beforeAll(() => {
  vi.stubGlobal('Intl', Object.assign(Object.create(Intl), { NumberFormat: IndianDefault }))
})

afterAll(() => {
  vi.unstubAllGlobals()
})

describe('clipboard — a pasted copy keeps the format code the engine gave the copied cell', () => {
  it('shows a total copied as 3,734,567 the same after paste on a browser set to Indian English', async () => {
    const cells = fromPartial<ClipboardDeps['cells']>({
      read: async () => ({
        inputs: [['=SUM(A:A)']],
        displays: [['3,734,567']],
        numFmts: [['#,##0']],
      }),
      write: () => {},
      overwrite: async () => {},
      formulas: async () => [],
    })
    const formats = createFormatsEngine()
    const clipboard = createClipboard({
      cells,
      getCurrentSheet: () => 'Sheet1',
      formats,
    })
    await clipboard.copy({ r0: 0, c0: 1, r1: 0, c1: 1 })
    await clipboard.paste('B2', undefined, 'all')
    const pasted = formats.get('B2', 'Sheet1').numberFormat
    expect(pasted).toBe('custom:#,##0')
    expect(applyNumberFmt('3734567', pasted)).toBe('3,734,567')
  })
})
