import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

import ImportLocationDialog from './ImportLocationDialog.vue'

vi.mock('frappe-ui', async () => {
  const radioDir = '../../../../../../node_modules/frappe-ui/src/components/Radio'
  const { default: Radio } = await import(/* @vite-ignore */ `${radioDir}/Radio.vue`)
  const { default: RadioGroup } = await import(/* @vite-ignore */ `${radioDir}/RadioGroup.vue`)
  const Dialog = defineComponent({
    props: { open: Boolean },
    emits: ['update:open'],
    setup:
      (props, { slots }) =>
      () =>
        props.open ? h('div', { role: 'dialog' }, [slots.default?.(), slots.actions?.()]) : null,
  })
  const Button = defineComponent({
    props: { label: { type: String, default: '' }, theme: { type: String, default: 'gray' } },
    emits: ['click'],
    setup:
      (props, { emit }) =>
      () =>
        h('button', { 'data-theme': props.theme, onClick: () => emit('click') }, props.label),
  })
  return { Dialog, Button, Radio, RadioGroup }
})

vi.mock('reka-ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('reka-ui')>()
  return {
    ...actual,
    DialogDescription: defineComponent({
      setup:
        (_, { slots }) =>
        () =>
          h('p', slots.default?.()),
    }),
  }
})

type FileInfo = {
  name: string
  sheets: number
  insertTabs?: string[]
  fillsBlank?: boolean
  rows?: number
  current?: string
  cell?: string
  lastRow?: number
  bookTabs?: number
}
type Asker = { ask: (file: FileInfo) => Promise<string | null> }

const csv: FileInfo = {
  name: 'sales-q4.csv',
  sheets: 1,
  insertTabs: ['sales-q4'],
  rows: 214,
  current: 'Sheet1',
  cell: 'B4',
  lastRow: 38,
  bookTabs: 3,
}
const book: FileInfo = {
  name: 'budget-2027.xlsx',
  sheets: 3,
  insertTabs: ['Summary', 'Costs', 'Headcount'],
  rows: 486,
  current: 'Sheet1',
  cell: 'B4',
  lastRow: 38,
  bookTabs: 3,
}

let unmount: (() => void) | null = null
afterEach(() => {
  unmount?.()
  document.body.innerHTML = ''
})

function mounted(): Asker {
  const dialog = ref<Asker | null>(null)
  const root = document.body.appendChild(document.createElement('div'))
  const app = createApp({ render: () => h(ImportLocationDialog, { ref: dialog }) })
  app.mount(root)
  unmount = () => app.unmount()
  return { ask: (file) => dialog.value!.ask(file) }
}

const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label)!
const radios = () => [...document.querySelectorAll<HTMLElement>('[role="radio"]')]
const radio = (label: string) => radios().find((r) => r.textContent?.includes(label))!
const checked = () => radios().find((r) => r.getAttribute('aria-checked') === 'true')
const key = async (el: Element, k: string) => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
  await new Promise((resolve) => setTimeout(resolve, 20))
}

describe('ImportLocationDialog', () => {
  it('lists all five choices, inserting new sheets unless told otherwise', async () => {
    const dialog = mounted()
    const asked = dialog.ask(csv)
    await nextTick()
    expect(document.body.textContent).toContain('sales-q4.csv')
    expect(radios().map((r) => r.querySelector('[data-slot="label"]')?.textContent)).toEqual([
      'Insert new sheet(s)',
      'Replace spreadsheet',
      'Replace current sheet',
      'Append to current sheet',
      'Replace data at selected cell',
    ])
    expect(checked()?.textContent).toContain('Insert new sheet(s)')
    button('Import').click()
    expect(await asked).toBe('insert')
  })

  it.each([
    ['Insert new sheet(s)', csv, 'Adds a new tab named “sales-q4”. Nothing else changes.'],
    ['Insert new sheet(s)', book, 'Adds 3 new tabs. Nothing else changes.'],
    ['Replace spreadsheet', csv, 'All 3 tabs are replaced by the file’s sheet.'],
    ['Replace spreadsheet', book, 'All 3 tabs are replaced by the file’s 3 sheets.'],
    ['Replace current sheet', csv, 'Sheet1 is cleared and filled from the file.'],
    ['Append to current sheet', csv, 'Adds the rows below row 38 of Sheet1.'],
    ['Replace data at selected cell', csv, 'Writes the data starting at B4 of Sheet1.'],
    [
      'Insert new sheet(s)',
      { ...csv, insertTabs: ['sales-q4 (2)'] },
      'Adds a new tab named “sales-q4 (2)”. Nothing else changes.',
    ],
    [
      'Insert new sheet(s)',
      { ...csv, fillsBlank: true, insertTabs: ['sales-q4'] },
      'Fills the empty sheet “sales-q4” with the file.',
    ],
    [
      'Insert new sheet(s)',
      { ...book, fillsBlank: true, insertTabs: ['Summary', 'Costs', 'Headcount'] },
      'Fills the empty sheet “Summary” and adds 2 new tabs.',
    ],
    ['Replace spreadsheet', { ...csv, bookTabs: 1 }, 'Sheet1 is replaced by the file’s sheet.'],
  ])('says what %s does for %s', async (label, file, line) => {
    const dialog = mounted()
    void dialog.ask(file)
    await nextTick()
    expect(radio(label).textContent).toContain(line)
  })

  it('says one-sheet choices are for one-sheet files, and skips them', async () => {
    const dialog = mounted()
    void dialog.ask(book)
    await nextTick()
    for (const label of [
      'Replace current sheet',
      'Append to current sheet',
      'Replace data at selected cell',
    ]) {
      expect(
        radio(label).hasAttribute('disabled') || radio(label).dataset.disabled !== undefined,
      ).toBe(true)
      expect(radio(label).textContent).toContain('Only for files with one sheet.')
    }
  })

  it('turns the button red only for Replace spreadsheet', async () => {
    const dialog = mounted()
    const asked = dialog.ask(csv)
    await nextTick()
    expect(button('Import').dataset.theme).toBe('gray')
    radio('Replace spreadsheet').click()
    await nextTick()
    expect(button('Replace and import').dataset.theme).toBe('red')
    radio('Append to current sheet').click()
    await nextTick()
    expect(button('Import').dataset.theme).toBe('gray')
    radio('Replace spreadsheet').click()
    await nextTick()
    button('Replace and import').click()
    expect(await asked).toBe('replaceBook')
  })

  it('moves the choice with the arrow keys and imports on Enter', async () => {
    const dialog = mounted()
    const asked = dialog.ask(csv)
    await nextTick()
    const first = radio('Insert new sheet(s)')
    first.focus()
    await key(first, 'ArrowDown')
    expect(checked()?.textContent).toContain('Replace spreadsheet')
    await key(document.activeElement ?? first, 'ArrowDown')
    expect(checked()?.textContent).toContain('Replace current sheet')
    await key(document.activeElement ?? first, 'Enter')
    expect(await asked).toBe('replaceTab')
  })

  it('answers nothing when cancelled', async () => {
    const dialog = mounted()
    const asked = dialog.ask(book)
    await nextTick()
    button('Cancel').click()
    expect(await asked).toBeNull()
  })
})
