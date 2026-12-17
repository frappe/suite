import { afterEach, describe, expect, it } from 'vitest'
import * as Vue from 'vue'
import { computed, createApp, defineComponent, nextTick, ref } from 'vue'
import { compileTemplate, parse, type SFCTemplateBlock } from 'vue/compiler-sfc'

import { Button } from '../../../../../../node_modules/frappe-ui/src/components/Button'
import {
  FORMULA_BAR_MAX_ROWS,
  formulaBarRows,
  isLineBreakKey,
  useFormulaBarExpanded,
} from './formulaBarText.js'
import editorSource from './index.vue?raw'

type TemplateNodes = NonNullable<SFCTemplateBlock['ast']>['children']

function formulaBarSource(): string {
  let found = ''
  const walk = (nodes: TemplateNodes) => {
    for (const node of nodes) {
      if (!('tag' in node)) continue
      const cls = node.props.find((p) => p.name === 'class' && p.type === 6)
      if (cls && 'value' in cls && cls.value?.content.split(/\s+/).includes('sn-formula-row'))
        found = node.loc.source
      else walk(node.children)
    }
  }
  walk(parse(editorSource).descriptor.template?.ast?.children ?? [])
  return found
}

let unmount: (() => void) | null = null
afterEach(() => {
  unmount?.()
  unmount = null
  document.body.innerHTML = ''
  localStorage.clear()
})

async function mountBar(value: string) {
  const source = formulaBarSource()
  expect(source, 'no .sn-formula-row in index.vue').not.toBe('')
  const { code } = compileTemplate({
    source,
    id: 'formula-bar',
    filename: 'index.vue',
    compilerOptions: { mode: 'function' },
  })
  const render = new Function('Vue', code)(Vue)
  const formulaValue = ref(value)
  const formulaBarFocused = ref(false)
  const formulaInputRef = ref<HTMLTextAreaElement | null>(null)
  const formulaBarExpanded = useFormulaBarExpanded({
    formulaInputRef,
    formulaValue,
    formulaBarFocused,
  })
  const Comp = defineComponent({
    components: {
      Button,
      Tooltip: defineComponent({
        setup:
          (_p, { slots }) =>
          () =>
            slots.default?.(),
      }),
    },
    setup: () => ({
      __: (s: string) => s,
      nameBox: 'A1',
      nameBoxText: 'A1',
      nameBoxTyped: ref(null),
      onNameBoxEnter: () => {},
      onNameBoxDone: () => {},
      formulaInputRef,
      formulaValue,
      formulaBarFocused,
      formulaBarExpanded,
      formulaRows: computed(() =>
        formulaBarRows(formulaValue.value, formulaBarFocused.value, formulaBarExpanded.value),
      ),
      readOnly: false,
      onFormulaInput: () => {},
      onFormulaKey: () => {},
      onFormulaBlur: () => {},
      acVisible: false,
      acUp: false,
      acItems: [],
      acIdx: 0,
      commitAc: () => {},
      AC_FUNS: new Map(),
    }),
    render,
  })
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp(Comp)
  app.mount(host)
  unmount = () => app.unmount()
  await nextTick()
  const bar = host.querySelector<HTMLInputElement | HTMLTextAreaElement>('[name="formula-bar"]')!
  return { bar, host, formulaValue, formulaBarFocused }
}

describe('the formula bar and line breaks', () => {
  it('shows each line of a multi-line cell', async () => {
    const { bar } = await mountBar('line one\nline two')
    expect(bar.value).toBe('line one\nline two')
  })

  it('keeps the line breaks while the cell is edited in the bar', async () => {
    const { bar } = await mountBar('line one\nline two')
    bar.focus()
    bar.value = bar.value + '!'
    bar.dispatchEvent(new Event('input'))
    expect(bar.value).toBe('line one\nline two!')
  })

  it('opens to every line while the bar has focus, over the grid, and closes on blur', async () => {
    const { bar, host } = await mountBar('line one\nline two')
    const row = host.querySelector<HTMLElement>('.sn-formula-row')!
    const rowClass = row.className
    expect(bar.getAttribute('rows')).toBe('1')
    bar.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await nextTick()
    expect(bar.getAttribute('rows')).toBe('2')
    expect(bar.parentElement?.classList.contains('sn-formula-field--open')).toBe(true)
    expect(row.className).toBe(rowClass)
    bar.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    await nextTick()
    expect(bar.getAttribute('rows')).toBe('1')
  })

  it('stays one line high for a one-line cell', async () => {
    const { bar } = await mountBar('hello')
    bar.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await nextTick()
    expect(bar.getAttribute('rows')).toBe('1')
  })
})

describe('expanding the formula bar', () => {
  const toggle = (host: HTMLElement) =>
    host.querySelector<HTMLButtonElement>('[name="formula-bar-toggle"]')!

  it('shows five lines without focus and grows the row instead of covering the grid', async () => {
    const { bar, host } = await mountBar('one\ntwo\nthree')
    const row = host.querySelector<HTMLElement>('.sn-formula-row')!
    expect(toggle(host).getAttribute('aria-expanded')).toBe('false')
    toggle(host).click()
    await nextTick()
    expect(bar.getAttribute('rows')).toBe(String(FORMULA_BAR_MAX_ROWS))
    expect(row.classList.contains('sn-formula-row--expanded')).toBe(true)
    expect(bar.parentElement?.classList.contains('sn-formula-field--open')).toBe(false)
    expect(toggle(host).getAttribute('aria-expanded')).toBe('true')
    bar.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await nextTick()
    expect(bar.getAttribute('rows')).toBe(String(FORMULA_BAR_MAX_ROWS))
    expect(bar.parentElement?.classList.contains('sn-formula-field--open')).toBe(false)
  })

  it('collapses back to the one-line bar', async () => {
    const { bar, host } = await mountBar('one\ntwo')
    const row = host.querySelector<HTMLElement>('.sn-formula-row')!
    toggle(host).click()
    await nextTick()
    toggle(host).click()
    await nextTick()
    expect(bar.getAttribute('rows')).toBe('1')
    expect(row.classList.contains('sn-formula-row--expanded')).toBe(false)
  })

  it('remembers the choice in this browser', async () => {
    const first = await mountBar('one\ntwo')
    toggle(first.host).click()
    await nextTick()
    unmount?.()
    unmount = null
    const { bar } = await mountBar('one\ntwo')
    expect(bar.getAttribute('rows')).toBe(String(FORMULA_BAR_MAX_ROWS))
  })

  it('starts a newly selected cell at its first line', async () => {
    const { bar, formulaValue, formulaBarFocused } = await mountBar('a\n'.repeat(20))
    let top = 0
    Object.defineProperty(bar, 'scrollTop', {
      get: () => top,
      set: (v: number) => (top = v),
      configurable: true,
    })
    bar.scrollTop = 120
    formulaValue.value = 'b\n'.repeat(20)
    await nextTick()
    expect(bar.scrollTop).toBe(0)
    formulaBarFocused.value = true
    bar.scrollTop = 120
    formulaValue.value = 'c\n'.repeat(20)
    await nextTick()
    expect(bar.scrollTop).toBe(120)
  })

  it('keeps the grid focused when the chevron is pressed', async () => {
    const { host } = await mountBar('one')
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    toggle(host).dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)
  })
})

describe('formula bar rows and keys', () => {
  it('counts lines only while focused, up to the cap', () => {
    expect(formulaBarRows('a\nb\nc', false)).toBe(1)
    expect(formulaBarRows('a\nb\nc', true)).toBe(3)
    expect(formulaBarRows('a\n'.repeat(20), true)).toBe(FORMULA_BAR_MAX_ROWS)
    expect(formulaBarRows(42, true)).toBe(1)
  })

  it('always uses the full height when expanded', () => {
    expect(formulaBarRows('a', false, true)).toBe(FORMULA_BAR_MAX_ROWS)
    expect(formulaBarRows('a\nb', true, true)).toBe(FORMULA_BAR_MAX_ROWS)
    expect(formulaBarRows('a\nb', true, false)).toBe(2)
  })

  it('adds a line break on Alt, Ctrl, Cmd or Shift with Enter, not plain Enter', () => {
    const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { key: 'Enter', ...init })
    expect(isLineBreakKey(key({}))).toBe(false)
    for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'])
      expect(isLineBreakKey(key({ [mod]: true }))).toBe(true)
    expect(isLineBreakKey(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }))).toBe(false)
  })
})
