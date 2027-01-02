import { reactive, watch } from 'vue'

/**
 * @param {Element | null} back
 * @param {() => void} [refocusGrid]
 * @returns {() => void}
 */
export function focusReturner(back, refocusGrid) {
  return () =>
    setTimeout(() => {
      const focused = document.activeElement
      if (focused && focused !== document.body) return
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true })
      else refocusGrid?.()
    })
}

/**
 * @param {{ getGrid: () => object | null, getViewport?: () => { width: number, height: number },
 *   refocusGrid?: () => void }} opts
 */
export function useContextMenu({
  getGrid,
  getViewport = () => ({ width: window.innerWidth, height: window.innerHeight }),
  refocusGrid,
}) {
  const contextMenu = reactive({
    open: false,
    x: 0,
    y: 0,
    targetRow: 0,
    targetCol: 0,
    mode: /** @type {'cell' | 'colHeader' | 'rowHeader'} */ ('cell'),
  })

  const tabMenu = reactive({ open: false, x: 0, bottom: 0, name: '' })
  let returnTo = null

  watch(
    () => contextMenu.open || tabMenu.open,
    (open, was) => {
      if (!was || open) return
      const restore = returnTo ?? refocusGrid
      returnTo = null
      restore?.()
    },
  )

  function openCanvasContextMenu(e) {
    e.preventDefault()
    tabMenu.open = false
    const grid = getGrid()
    const hit = grid.getHitRegion(e.clientX, e.clientY)

    const pre = grid.getPreMousedownSel?.()
    const cur = grid.getSelection()
    const hc = hit.cell
    if (
      pre &&
      hc &&
      (pre.r0 !== pre.r1 || pre.c0 !== pre.c1) &&
      hc.r >= pre.r0 &&
      hc.r <= pre.r1 &&
      hc.c >= pre.c0 &&
      hc.c <= pre.c1 &&
      (cur.r0 !== pre.r0 || cur.r1 !== pre.r1 || cur.c0 !== pre.c0 || cur.c1 !== pre.c1)
    ) {
      grid.setSelection?.(pre)
    }

    const sel = grid.getSelection()
    contextMenu.targetRow = hit.headerRow ?? hit.cell?.r ?? sel.r0
    contextMenu.targetCol = hit.headerCol ?? hit.cell?.c ?? sel.c0
    contextMenu.mode =
      hit.headerCol != null ? 'colHeader' : hit.headerRow != null ? 'rowHeader' : 'cell'

    const vp = getViewport()
    contextMenu.x = Math.min(e.clientX, vp.width - 260)
    contextMenu.y = e.clientY
    contextMenu.open = true
  }

  function openContextMenuAtActiveCell(canvasEl) {
    const grid = getGrid()
    if (!grid) return
    tabMenu.open = false
    const sel = grid.getSelection()
    const rect = grid.getCellRect?.(sel.r0, sel.c0)
    const canvasBox = canvasEl?.getBoundingClientRect?.()
    const vp = getViewport()
    contextMenu.targetRow = sel.r0
    contextMenu.targetCol = sel.c0
    contextMenu.mode = sel.mode === 'col' ? 'colHeader' : sel.mode === 'row' ? 'rowHeader' : 'cell'
    contextMenu.x = Math.min((canvasBox?.left ?? 0) + (rect?.x ?? 0), vp.width - 260)
    contextMenu.y = Math.min(
      (canvasBox?.top ?? 0) + (rect ? rect.y + rect.height : 0),
      vp.height - 260,
    )
    contextMenu.open = true
  }

  function placeTabMenu(x, y, name, restore) {
    const vp = getViewport()
    contextMenu.open = false
    returnTo = restore
    tabMenu.name = name
    tabMenu.x = Math.min(x, vp.width - 220)
    tabMenu.bottom = vp.height - y + 2
    tabMenu.open = true
  }

  function openTabMenu(e, name) {
    placeTabMenu(e.clientX, e.clientY, name, null)
  }

  function openTabMenuAt(tabEl, name, restore) {
    const box = tabEl.getBoundingClientRect()
    placeTabMenu(box.left, box.top, name, restore)
  }

  return {
    contextMenu,
    tabMenu,
    openCanvasContextMenu,
    openContextMenuAtActiveCell,
    openTabMenu,
    openTabMenuAt,
  }
}
