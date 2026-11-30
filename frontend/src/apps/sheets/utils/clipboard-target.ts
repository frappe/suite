export interface ClipboardTargetState {
  activeEl: unknown
  canvasEl: unknown
  formulaEl: unknown
  gridWrap: { contains(el: unknown): boolean } | null | undefined
  editing: boolean
}

export function isCanvasClipboardTarget({
  activeEl,
  canvasEl,
  formulaEl,
  gridWrap,
  editing,
}: ClipboardTargetState): boolean {
  if (editing || activeEl === formulaEl) return false
  return activeEl === canvasEl || !!gridWrap?.contains(activeEl)
}
