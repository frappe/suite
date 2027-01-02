import { translate as __ } from '@/platform/translation/translate'

import { colLabel } from '../../utils/cells.js'
import {
  AC_FUNS,
  describeSignature,
  detectAdjacentRange,
  isNumericText,
  matchFunctions,
  parseAcToken,
  parseSignatureContext,
  shouldSuggestRange,
} from '../../utils/formula-ac.js'
import type { Cell } from '../selection.js'
import { refForRange, type PickRect, type RangePicker } from './range-picker.js'

export type AcItem =
  | { kind: 'fn' | 'sheet'; name: string }
  | { kind: 'range'; name: string; rect: PickRect }

export interface AutocompleteOptions {
  parent: HTMLElement
  input: HTMLTextAreaElement
  picker: Pick<RangePicker, 'showSuggestion' | 'dropSuggestion' | 'acceptSuggestion'>
  activeCell(): Cell
  displayAt(r: number, c: number): string | undefined
  sheetNames(): string[]
  crossSheetName(): string | null
  onInput(value: string): void
  render(): void
}

export interface Autocomplete {
  update(value: string, caret: number): void
  hide(): void
  handleKey(e: KeyboardEvent): boolean
  readonly items: readonly AcItem[]
  remove(): void
}

const ACTIVE_BG = 'var(--surface-gray-2)'
const MAX_FUNCTIONS = 6
const MAX_SHEETS = 3

export function createAutocomplete(o: AutocompleteOptions): Autocomplete {
  const el = document.createElement('div')
  el.style.cssText = [
    'position:absolute',
    'display:none',
    'z-index:var(--sn-z-overlay-list)',
    'background:var(--surface-elevation-2)',
    'border:1px solid var(--outline-gray-2)',
    'border-radius:var(--radius-3)',
    'box-shadow:var(--elevation-lg)',
    'min-width:200px',
    'max-height:208px',
    'overflow-y:auto',
    'padding:4px 0',
    'font:13px Inter,system-ui,sans-serif',
  ].join(';')
  o.parent.appendChild(el)

  let items: AcItem[] = []
  let idx = 0

  function clearSuggestion(): void {
    if (o.picker.dropSuggestion()) o.render()
  }
  interface PlaceUnderEditorResult {
    ox: number
    oy: number
  }

  function placeUnderEditor(): PlaceUnderEditorResult {
    const ox = parseFloat(o.input.style.left) || 0
    const oy = parseFloat(o.input.style.top) || 0
    const oh = parseFloat(o.input.style.height) || 24
    el.style.left = ox + 'px'
    el.style.top = oy + oh + 2 + 'px'
    el.style.display = 'block'
    return { ox, oy }
  }

  function rangeSuggestion(value: string, caret: number): AcItem | null {
    if (!shouldSuggestRange(value, caret)) return null
    const at = o.activeCell()
    const rect = detectAdjacentRange(at.r, at.c, (r, c) => isNumericText(o.displayAt(r, c)))
    if (!rect) return null
    return { kind: 'range', name: refForRange(rect, o.crossSheetName(), colLabel), rect }
  }

  function update(value: string, caret: number): void {
    clearSuggestion()
    const token = parseAcToken(value, caret)
    if (!token) {
      const sug = rangeSuggestion(value, caret)
      if (sug && sug.kind === 'range') {
        items = [sug]
        idx = 0
        o.picker.showSuggestion(sug.rect)
        renderList()
        o.render()
        return
      }
      showSignature(value, caret)
      return
    }
    const up = token.tok.toUpperCase()
    const fns = matchFunctions(up, MAX_FUNCTIONS)
    const sheets = o
      .sheetNames()
      .filter((n) => n.toUpperCase().startsWith(up) && !fns.includes(n.toUpperCase()))
      .slice(0, MAX_SHEETS)
    items = [
      ...fns.map((name): AcItem => ({ name, kind: 'fn' })),
      ...sheets.map((name): AcItem => ({ name, kind: 'sheet' })),
    ]
    if (!items.length) {
      hide()
      return
    }
    idx = 0
    renderList()
  }

  function renderList(): void {
    el.innerHTML = ''
    items.forEach((item, i) => {
      const row = document.createElement('div')
      row.style.cssText = `display:flex;align-items:baseline;gap:10px;padding:6px 12px;cursor:pointer;white-space:nowrap;border-radius:4px;${i === idx ? `background:${ACTIVE_BG};` : ''}`
      const right =
        item.kind === 'sheet'
          ? `<span style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--ink-cyan-6);background:var(--surface-cyan-1);border-radius:var(--radius-1);padding:1px 5px;">${__('sheet')}</span>`
          : item.kind === 'range'
            ? `<span style="font-size:11px;color:var(--ink-gray-5);">${__('Tab to fill range')}</span>`
            : `<span style="font-size:11px;color:var(--ink-gray-5);">${AC_FUNS.get(item.name) ?? ''}</span>`
      const name = document.createElement('span')
      name.style.cssText = 'font-weight:600;min-width:80px;color:var(--ink-gray-9);'
      name.textContent = item.name
      row.innerHTML = right
      row.prepend(name)
      row.addEventListener('mousedown', (e) => {
        e.preventDefault()
        accept(item)
      })
      row.addEventListener('mouseover', () => {
        idx = i
        highlight()
      })
      el.appendChild(row)
    })
    const { oy } = placeUnderEditor()
    if (el.getBoundingClientRect().bottom > window.innerHeight - 8) {
      el.style.top = Math.max(0, oy - el.offsetHeight - 2) + 'px'
    }
  }

  function highlight(): void {
    Array.from(el.children).forEach((row, i) => {
      if (row instanceof HTMLElement) row.style.background = i === idx ? ACTIVE_BG : ''
    })
  }

  function hide(): void {
    items = []
    idx = 0
    clearSuggestion()
    el.style.display = 'none'
  }

  function showSignature(value: string, caret: number): void {
    const ctx = parseSignatureContext(value, caret)
    const desc = ctx && describeSignature(ctx.fn, ctx.argIndex)
    if (!ctx || !desc) {
      hide()
      return
    }
    items = []
    idx = 0
    const params = desc.params
      .map((p, i) => (i === desc.active ? `<b style="color:var(--ink-gray-9);">${p}</b>` : p))
      .join(', ')
    el.innerHTML =
      `<div style="padding:6px 12px;white-space:nowrap;color:var(--ink-gray-5);">` +
      `<span style="font-weight:600;color:var(--ink-gray-9);">${ctx.fn}</span>(${params})</div>`
    placeUnderEditor()
  }

  function setValue(value: string, caret: number): void {
    o.input.value = value
    o.input.setSelectionRange(caret, caret)
    o.onInput(value)
  }

  function accept(item: AcItem): void {
    const input = o.input
    const caret = input.selectionStart ?? input.value.length
    if (item.kind === 'range') {
      setValue(
        input.value.slice(0, caret) + item.name + input.value.slice(caret),
        caret + item.name.length,
      )
      o.picker.acceptSuggestion(item.rect)
      hide()
      input.focus()
      o.render()
      return
    }
    const token = parseAcToken(input.value, caret)
    if (!token) {
      hide()
      input.focus()
      return
    }
    const suffix = item.kind === 'sheet' ? '!' : '()'
    const next =
      input.value.slice(0, token.tokStart) + item.name + suffix + input.value.slice(caret)
    const pos = token.tokStart + item.name.length + 1
    setValue(next, pos)
    input.focus()
    update(next, pos)
  }

  function handleKey(e: KeyboardEvent): boolean {
    if (!items.length) return false
    const cur = items[idx]
    const acceptKey = cur?.kind === 'range' ? e.key === 'Tab' : e.key === 'Tab' || e.key === 'Enter'
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      idx = Math.min(idx + 1, items.length - 1)
      highlight()
      return true
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      idx = Math.max(idx - 1, 0)
      highlight()
      return true
    }
    if (acceptKey && cur) {
      e.preventDefault()
      accept(cur)
      return true
    }
    if (e.key === 'Escape') {
      hide()
      return true
    }
    return false
  }

  return {
    update,
    hide,
    handleKey,
    get items() {
      return items
    },
    remove: () => el.remove(),
  }
}
