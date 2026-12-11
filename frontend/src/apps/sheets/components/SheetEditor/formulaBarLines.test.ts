import { afterEach, describe, expect, it } from 'vitest'
import * as Vue from 'vue'
import { computed, createApp, defineComponent, nextTick, ref } from 'vue'
import { compileTemplate, parse, type SFCTemplateBlock } from 'vue/compiler-sfc'

import { FORMULA_BAR_MAX_ROWS, formulaBarRows, isLineBreakKey } from './formulaBarText.js'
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
  const Comp = defineComponent({
    components: {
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
      formulaInputRef: ref(null),
      formulaValue,
      formulaBarFocused,
      formulaRows: computed(() => formulaBarRows(formulaValue.value, formulaBarFocused.value)),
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
  return { bar, host }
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

describe('formula bar rows and keys', () => {
  it('counts lines only while focused, up to the cap', () => {
    expect(formulaBarRows('a\nb\nc', false)).toBe(1)
    expect(formulaBarRows('a\nb\nc', true)).toBe(3)
    expect(formulaBarRows('a\n'.repeat(20), true)).toBe(FORMULA_BAR_MAX_ROWS)
    expect(formulaBarRows(42, true)).toBe(1)
  })

  it('adds a line break on Alt, Ctrl, Cmd or Shift with Enter, not plain Enter', () => {
    const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { key: 'Enter', ...init })
    expect(isLineBreakKey(key({}))).toBe(false)
    for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'])
      expect(isLineBreakKey(key({ [mod]: true }))).toBe(true)
    expect(isLineBreakKey(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true }))).toBe(false)
  })
})
