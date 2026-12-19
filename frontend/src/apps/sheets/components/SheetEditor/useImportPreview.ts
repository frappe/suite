import { computed, shallowRef, watch, type Ref } from 'vue'

import type { PreviewTab } from '../../sync/editor/importPreview'

export interface PreviewEngine {
  readonly sheets: readonly string[]
}

export interface ImportPreviewOptions {
  read: () => Promise<PreviewTab[]>
  engine: () => PreviewEngine | null
  isWaiting: () => boolean
  rename: (sheet: string, name: string) => void
  add: (name: string) => void
  write: (sheet: string, cells: Record<string, string>) => void
  isLive: () => boolean
  currentSheet: Ref<string>
  sheetNames: Ref<string[]>
  switchSheet: (name: string) => void
}

export function useImportPreview(options: ImportPreviewOptions) {
  const { read, engine, isWaiting, rename, add, write, isLive } = options
  const { currentSheet, sheetNames, switchSheet } = options
  const state = shallowRef<'idle' | 'reading' | 'shown'>('idle')
  const isShown = computed(() => state.value === 'shown')
  let shownOn: PreviewEngine | null = null
  let tab: string | null = null

  async function show(): Promise<void> {
    if (state.value !== 'idle') return
    state.value = 'reading'
    const local = engine()
    const tabs = await read()
    const [first, ...rest] = tabs
    if (!first || !local || engine() !== local || !isWaiting() || isLive()) {
      state.value = 'idle'
      return
    }
    const sheet = local.sheets[0]
    if (sheet !== undefined && sheet !== first.name) rename(sheet, first.name)
    for (const { name } of rest) add(name)
    for (const { name, cells } of tabs) write(name, cells)
    shownOn = local
    state.value = 'shown'
  }

  function keepTab(): void {
    const kept = tab
    if (!kept || !isLive() || !sheetNames.value.includes(kept)) return
    tab = null
    if (kept !== currentSheet.value) switchSheet(kept)
  }

  watch(currentSheet, (sheet) => {
    if (shownOn && engine() === shownOn) tab = sheet
  })
  watch(sheetNames, keepTab)

  return { show, isShown, keepTab }
}
