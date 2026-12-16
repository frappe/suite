interface Container {
  contains(el: unknown): boolean
}

export interface ClipboardTargetState {
  activeEl: unknown
  canvasEl: unknown
  formulaEl: unknown
  gridWrap: Container | null | undefined
  editorRoot?: Container | null
  bodyEl?: unknown
  pageTextSelected?: boolean
  editing: boolean
}

const TEXT_FIELDS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])
const POPUPS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

function isQuietControl(el: unknown): boolean {
  if (typeof el !== 'object' || el === null) return false
  if ('isContentEditable' in el && el.isContentEditable === true) return false
  if (
    'tagName' in el &&
    typeof el.tagName === 'string' &&
    TEXT_FIELDS.has(el.tagName.toUpperCase())
  )
    return false
  return !('closest' in el && typeof el.closest === 'function' && el.closest(POPUPS))
}

export function isCanvasClipboardTarget({
  activeEl,
  canvasEl,
  formulaEl,
  gridWrap,
  editorRoot,
  bodyEl,
  pageTextSelected,
  editing,
}: ClipboardTargetState): boolean {
  if (editing || activeEl === formulaEl) return false
  if (activeEl === canvasEl || !!gridWrap?.contains(activeEl)) return true
  if (!gridWrap || !editorRoot || pageTextSelected) return false
  if (activeEl == null || activeEl === bodyEl) return true
  return editorRoot.contains(activeEl) && isQuietControl(activeEl)
}
