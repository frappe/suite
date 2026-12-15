import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'

import type { PreviewTab } from '../../sync/editor/importPreview'
import { useImportPreview, type PreviewEngine } from './useImportPreview'

const tabs: PreviewTab[] = [
  { name: 'Costs', cells: { A1: 'Name', B1: 'Cost' } },
  { name: 'Notes', cells: { B3: 'x' } },
]

interface SheetNow {
  engine: PreviewEngine | null
  isWaiting: boolean
  isLive: boolean
}

function preparingSheet() {
  const local: PreviewEngine = { sheets: ['Sheet1'] }
  const now: SheetNow = {
    engine: local,
    isWaiting: true,
    isLive: false,
  }
  const written: string[] = []
  const currentSheet = ref('Sheet1')
  const sheetNames = ref(['Sheet1'])
  const switchSheet = vi.fn((name: string) => (currentSheet.value = name))
  let answered = (_tabs: PreviewTab[]) => {}
  const preview = useImportPreview({
    read: () => new Promise((resolve) => (answered = resolve)),
    engine: () => now.engine,
    isWaiting: () => now.isWaiting,
    rename: (sheet, name) => written.push(`rename ${sheet} ${name}`),
    add: (name) => written.push(`add ${name}`),
    write: (sheet, cells) => written.push(`write ${sheet} ${Object.keys(cells).join(',')}`),
    isLive: () => now.isLive,
    currentSheet,
    sheetNames,
    switchSheet,
  })
  const show = async (answer = tabs) => {
    const shown = preview.show()
    answered(answer)
    await shown
  }
  const goLive = () => {
    now.engine = { sheets: [] }
    now.isWaiting = false
    now.isLive = true
  }
  return { preview, show, now, written, currentSheet, sheetNames, switchSheet, goLive }
}

describe('the preview of a sheet being prepared', () => {
  it('names the tabs after the file and writes their first cells into the waiting engine', async () => {
    const sheet = preparingSheet()

    await sheet.show()

    expect(sheet.written).toEqual([
      'rename Sheet1 Costs',
      'add Notes',
      'write Costs A1,B1',
      'write Notes B3',
    ])
    expect(sheet.preview.isShown.value).toBe(true)
  })

  it('writes nothing when the sheet went live, or its engine changed, while the preview was read', async () => {
    for (const change of ['live', 'engine', 'failed'] as const) {
      const sheet = preparingSheet()
      const shown = sheet.preview.show()
      if (change === 'live') sheet.goLive()
      if (change === 'engine') sheet.now.engine = { sheets: ['Sheet1'] }
      if (change === 'failed') sheet.now.isWaiting = false
      await sheet.show()
      await shown

      expect(sheet.written).toEqual([])
      expect(sheet.preview.isShown.value).toBe(false)
    }
  })

  it('reads the preview again on the next tick when there was none yet', async () => {
    const sheet = preparingSheet()
    await sheet.show([])
    expect(sheet.preview.isShown.value).toBe(false)

    await sheet.show()
    expect(sheet.preview.isShown.value).toBe(true)
    expect(sheet.written).toHaveLength(4)
  })

  it('stays on the tab picked in the preview once the live tabs arrive', async () => {
    const sheet = preparingSheet()
    await sheet.show()
    sheet.sheetNames.value = ['Costs', 'Notes']
    sheet.currentSheet.value = 'Notes'
    await nextTick()

    sheet.goLive()
    sheet.currentSheet.value = 'Sheet1'
    sheet.sheetNames.value = ['Sheet1']
    await nextTick()
    expect(sheet.switchSheet).not.toHaveBeenCalled()
    sheet.currentSheet.value = 'Costs'
    sheet.sheetNames.value = ['Costs', 'Notes']
    await nextTick()

    expect(sheet.switchSheet).toHaveBeenCalledWith('Notes')
    expect(sheet.currentSheet.value).toBe('Notes')
    sheet.currentSheet.value = 'Costs'
    sheet.sheetNames.value = ['Costs', 'Notes', 'More']
    await nextTick()
    expect(sheet.currentSheet.value).toBe('Costs')
  })
})
