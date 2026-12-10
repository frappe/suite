import fs from 'node:fs'
import { createRequire } from 'node:module'
import { initSync } from '@ironcalc/wasm'
import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import type { ClientOptions } from '../../core/client'
import { createFormatsEngine } from '../../engine/formats'
import { createNamedRanges } from '../../engine/named-ranges'
import { applyNumberFmt } from '../../utils/format-number'
import { useWorkbook } from './useWorkbook.js'

vi.mock('../../core/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../core/client')>()
  const { createWorkerHost } = await import('../../core/worker')
  const workerPort = () => {
    const host = createWorkerHost()
    const port: NonNullable<ClientOptions['port']> = {
      onmessage: null,
      postMessage(message) {
        const sent = structuredClone(message)
        setTimeout(() => port.onmessage?.(fromPartial({ data: host.handle(sent) })), 0)
      },
    }
    return port
  }
  return {
    ...actual,
    createWorkbookClient: (o: ClientOptions = {}) =>
      actual.createWorkbookClient({ ...o, port: o.port ?? workerPort() }),
  }
})

const require = createRequire(import.meta.url)
initSync({ module: fs.readFileSync(require.resolve('@ironcalc/wasm/wasm_bg.wasm')) })

const WHOLE_COLUMN = { r0: 0, c0: 0, r1: 1048575, c1: 0 }

async function sheetWith(cells: Record<string, string>, numberFormats: Record<string, string>) {
  const formats = createFormatsEngine()
  for (const [id, numberFormat] of Object.entries(numberFormats))
    formats.set(id, { numberFormat }, 'Sheet1')
  const book = useWorkbook({
    currentSheet: ref('Sheet1'),
    namedRanges: () => createNamedRanges(),
    getGrid: () => null,
    sheetNames: () => ['Sheet1'],
    syncNames: () => {},
    onVersion: () => {},
    onUsedExtent: () => {},
    onCrash: () => {},
    numberFormatOf: (id: string, sheet: string) => formats.get(id, sheet).numberFormat,
  })
  await book.startEngine()
  book.writeInputs('Sheet1', cells)
  await book.engineClient()!.idle()
  const step = async (delta: number) => {
    const next = await book.decimalFormats(WHOLE_COLUMN, 'Sheet1', delta)
    for (const [id, numberFormat] of Object.entries(next))
      formats.set(id, { numberFormat }, 'Sheet1')
  }
  const shown = async () => {
    const { displays } = await book.readRect('Sheet1', { r0: 0, c0: 0, r1: 5, c1: 0 })
    return displays.map(([display = ''], row) =>
      applyNumberFmt(display, formats.get(`A${row + 1}`, 'Sheet1').numberFormat),
    )
  }
  return { step, shown, formats }
}

describe('decimal places on a whole column', () => {
  it('fewer decimals changes every number cell, starting from what each one shows', async () => {
    const { step, shown } = await sheetWith(
      { A1: 'Amount', A2: '1234.5678', A3: '12.345', A4: '7.5', A5: '1,234.56', A6: '3' },
      { A2: 'number:3' },
    )
    expect(await shown()).toEqual(['Amount', '1,234.568', '12.345', '7.5', '1,234.56', '3'])
    await step(-1)
    expect(await shown()).toEqual(['Amount', '1,234.57', '12.35', '8', '1,234.6', '3'])
  })

  it('more decimals changes every number cell and leaves text and empty cells alone', async () => {
    const { step, shown, formats } = await sheetWith(
      { A1: 'Amount', A2: '1234.5', A3: '12', A4: '', A5: '$5' },
      { A1: 'number:1' },
    )
    await step(1)
    expect(await shown()).toEqual(['Amount', '1,234.50', '12.0', '', '$5.0', ''])
    expect(formats.get('A1', 'Sheet1').numberFormat).toBe('number:1')
    expect(formats.get('A4', 'Sheet1').numberFormat).toBeUndefined()
    expect(formats.get('A6', 'Sheet1').numberFormat).toBeUndefined()
  })

  it('steps a pasted copy that kept the engine format code', async () => {
    const { step, shown } = await sheetWith(
      { A1: 'Total', A2: '3734567', A3: '1234.5' },
      { A2: 'custom:#,##0', A3: 'custom:#,##0.00' },
    )
    await step(1)
    expect(await shown()).toEqual(['Total', '3,734,567.0', '1,234.500', '', '', ''])
    await step(-2)
    expect(await shown()).toEqual(['Total', '3,734,567', '1,234.5', '', '', ''])
  })
})
