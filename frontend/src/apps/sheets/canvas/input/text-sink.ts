import { cellFontPx, cellFontWeight } from '../chip-geometry.js'
import { FONT_FAMILY, trackingPx } from '../constants.js'
import type { CellFormat } from '../types.js'

export interface TextSinkOptions {
  parent: HTMLElement
  canvas: HTMLElement
  activeRect(): { x: number; y: number; w: number; h: number }
  activeFormat?(): CellFormat
  getZoom?(): number
  canEdit(): boolean
  onText(text: string): void
}

export interface TextSink {
  el: HTMLTextAreaElement
  destroy(): void
}

const HIDDEN = [
  'position:absolute',
  'left:0',
  'top:0',
  'width:1px',
  'height:1px',
  'padding:0',
  'border:0',
  'margin:0',
  'opacity:0',
  'resize:none',
  'overflow:hidden',
  'white-space:pre',
  'pointer-events:none',
  'outline:none',
  'z-index:var(--sn-z-behind)',
].join(';')

function isImeKey(e: KeyboardEvent): boolean {
  return e.isComposing || e.keyCode === 229 || e.key === 'Process' || e.key === 'Unidentified'
}

export function createTextSink(o: TextSinkOptions): TextSink {
  const { canvas } = o
  const el = document.createElement('textarea')
  el.tabIndex = -1
  el.spellcheck = false
  el.autocomplete = 'off'
  el.setAttribute('autocorrect', 'off')
  el.setAttribute('autocapitalize', 'off')
  el.style.cssText = HIDDEN
  o.parent.appendChild(el)

  function onCanvasFocus(): void {
    el.focus({ preventScroll: true })
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (isImeKey(e)) return
    const copy = new KeyboardEvent('keydown', {
      key: e.key,
      code: e.code,
      location: e.location,
      repeat: e.repeat,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      modifierAltGraph: e.getModifierState('AltGraph'),
      bubbles: true,
      cancelable: true,
    })
    e.stopPropagation()
    if (!canvas.dispatchEvent(copy)) e.preventDefault()
  }

  function take(): string {
    const text = el.value
    el.value = ''
    return text
  }

  let composing = false

  function onInput(e: Event): void {
    if (composing || ('isComposing' in e && e.isComposing)) return
    const type = 'inputType' in e ? e.inputType : undefined
    const text = take()
    if (!text || type === 'insertFromPaste' || type === 'insertFromDrop') return
    o.onText(text)
  }

  function onCompositionStart(): void {
    composing = true
    if (!o.canEdit()) return
    const r = o.activeRect()
    el.style.left = r.x + 'px'
    el.style.top = r.y + 'px'
    el.style.width = r.w + 'px'
    el.style.height = r.h + 'px'
    const fmt = o.activeFormat?.() ?? {}
    const zoom = o.getZoom?.() ?? 1
    const size = cellFontPx(fmt)
    const style = fmt.italic ? 'italic' : 'normal'
    el.style.padding = `0 ${4 * zoom}px`
    el.style.font = `${style} ${cellFontWeight(fmt)} ${size * zoom}px ${fmt.fontFamily || FONT_FAMILY}`
    el.style.letterSpacing = trackingPx(size) * zoom + 'px'
    el.style.background = 'var(--surface-base, #FFFFFF)'
    el.style.opacity = '1'
    el.style.zIndex = 'var(--sn-z-grid-editor)'
  }

  function onCompositionEnd(e: CompositionEvent): void {
    composing = false
    el.style.cssText = HIDDEN
    take()
    if (e.data) o.onText(e.data)
  }

  canvas.addEventListener('focus', onCanvasFocus)
  el.addEventListener('keydown', onKeyDown)
  el.addEventListener('input', onInput)
  el.addEventListener('compositionstart', onCompositionStart)
  el.addEventListener('compositionend', onCompositionEnd)

  return {
    el,
    destroy() {
      canvas.removeEventListener('focus', onCanvasFocus)
      el.removeEventListener('keydown', onKeyDown)
      el.removeEventListener('input', onInput)
      el.removeEventListener('compositionstart', onCompositionStart)
      el.removeEventListener('compositionend', onCompositionEnd)
      el.remove()
    },
  }
}
