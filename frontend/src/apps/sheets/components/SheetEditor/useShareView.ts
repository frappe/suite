import { onScopeDispose, watch, type Ref } from 'vue'

import type { Grid } from '../../canvas/types'
import type { Selection } from '../../sync/editor/sheetSync'

export interface ShareViewOptions {
  followers: Readonly<Ref<number>>
  currentSheet: Readonly<Ref<string>>
  getGrid: () => Pick<Grid, 'getVisible' | 'onRender'> | null | undefined
  shareView: (view: Selection | null) => void
  everyMs?: number
}

const EVERY_MS = 100

export function useShareView(options: ShareViewOptions): void {
  const everyMs = options.everyMs ?? EVERY_MS
  let stopRenders: (() => void) | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let isDirty = false
  let sharedKey: string | null = null

  function send() {
    const grid = options.getGrid()
    if (!grid) return
    const sheet = options.currentSheet.value
    const view = { sheet, ...grid.getVisible() }
    const key = JSON.stringify(view)
    if (key === sharedKey) return
    sharedKey = key
    options.shareView(view)
  }

  function queue() {
    if (timer) {
      isDirty = true
      return
    }
    send()
    timer = setTimeout(() => {
      timer = null
      if (isDirty) {
        isDirty = false
        queue()
      }
    }, everyMs)
  }

  function start() {
    if (stopRenders) return
    const grid = options.getGrid()
    if (!grid) return
    stopRenders = grid.onRender(queue)
    queue()
  }

  function stop() {
    stopRenders?.()
    stopRenders = null
    if (timer) clearTimeout(timer)
    timer = null
    isDirty = false
    if (sharedKey === null) return
    sharedKey = null
    options.shareView(null)
  }

  watch(options.followers, (count) => (count > 0 ? start() : stop()), { immediate: true })

  onScopeDispose(() => {
    stopRenders?.()
    if (timer) clearTimeout(timer)
  })
}
