import { DialogContent, DialogDescription, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as Vue from 'vue'
import { createApp, defineComponent, h, nextTick, reactive, ref, type Component } from 'vue'
import { compileTemplate, parse, type SFCTemplateBlock } from 'vue/compiler-sfc'

import AISettingsDialog from './AISettingsDialog.vue'
import ChartDialog from './ChartDialog.vue'
import ConditionalFormatDialog from './ConditionalFormatDialog.vue'
import HyperlinkDialog from './HyperlinkDialog.vue'
import ImportLocationDialog from './ImportLocationDialog.vue'
import editorSource from './index.vue?raw'
import NamedRangesDialog from './NamedRangesDialog.vue'
import PivotDialog from './PivotDialog.vue'
import SortDialog from './SortDialog.vue'
import ValidationDialog from './ValidationDialog.vue'

vi.mock('frappe-ui', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  const Dialog = defineComponent({
    props: { open: Boolean, title: { type: String, default: '' } },
    emits: ['update:open'],
    setup:
      (props, { slots, emit }) =>
      () =>
        h(
          DialogRoot,
          { open: props.open, 'onUpdate:open': (v: boolean) => emit('update:open', v) },
          () =>
            h(DialogPortal, () =>
              h(DialogContent, () => [
                h(DialogTitle, () => props.title),
                slots.default?.({ close: () => emit('update:open', false) }),
              ]),
            ),
        ),
  })
  const Stub = defineComponent({ inheritAttrs: false, render: () => h('div') })
  const stubs = { ...actual, Dialog }
  return new Proxy(stubs, {
    get: (target, key: string) => (key in target ? target[key] : Stub),
    has: () => true,
  })
})

vi.mock('@/api', () => ({
  api: () => Promise.resolve({}),
  client: { get: () => Promise.resolve({}), post: () => Promise.resolve({}) },
}))

const MISSING = 'Missing `Description`'

let unmount: (() => void) | null = null
afterEach(async () => {
  await vi.dynamicImportSettled()
  unmount?.()
  unmount = null
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

type Opener = { open?: (...args: unknown[]) => void; ask?: (file: unknown) => unknown }

async function openDialog(
  comp: Component,
  props: Record<string, unknown>,
  open?: (d: Opener) => void,
) {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const dialog = ref<Opener | null>(null)
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({ render: () => h(comp, { ref: dialog, ...props }) })
  app.config.globalProperties.__ = (text: string) => text
  app.mount(root)
  unmount = () => app.unmount()
  if (open && dialog.value) open(dialog.value)
  for (let i = 0; i < 3; i++) await nextTick()
  return warn
}

const readRange = () => []
const namedRanges = { list: () => [], getAll: () => ({}), get: () => null }
const condFormat = { list: () => [], getRules: () => [], rules: () => [] }

const CASES: [string, Component, Record<string, unknown>, ((d: Opener) => void)?][] = [
  ['HyperlinkDialog', HyperlinkDialog, { hasLink: false }, (d) => d.open?.('a', 'b')],
  [
    'ImportLocationDialog',
    ImportLocationDialog,
    {},
    (d) => void d.ask?.({ name: 'a.csv', sheets: 1 }),
  ],
  [
    'SortDialog',
    SortDialog,
    {},
    (d) => d.open?.({ rect: { r0: 0, c0: 0, r1: 3, c1: 1 }, col: 0, header: true, totals: false }),
  ],
  ['ValidationDialog', ValidationDialog, {}, (d) => d.open?.(null)],
  ['ConditionalFormatDialog', ConditionalFormatDialog, { condFormat }, (d) => d.open?.(null)],
  ['NamedRangesDialog', NamedRangesDialog, { modelValue: true, namedRanges }],
  ['AISettingsDialog', AISettingsDialog, { modelValue: true }],
  ['ChartDialog', ChartDialog, { modelValue: true, readRange, usedExtent: () => null }],
  ['PivotDialog', PivotDialog, { modelValue: true, readRange }],
]

describe('Sheets dialogs', () => {
  it.each(CASES)('%s has a description', async (_name, comp, props, open) => {
    const warn = await openDialog(comp, props, open)
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
    expect(warn.mock.calls.filter((args) => String(args[0]).includes(MISSING))).toEqual([])
  })
})

type TemplateNodes = NonNullable<SFCTemplateBlock['ast']>['children']

function editorDialogs(): string[] {
  const found: string[] = []
  const walk = (nodes: TemplateNodes) => {
    for (const node of nodes) {
      if (!('tag' in node)) continue
      if (node.tag === 'Dialog') found.push(node.loc.source)
      else walk(node.children)
    }
  }
  walk(parse(editorSource).descriptor.template?.ast?.children ?? [])
  return found
}

async function fromTemplate(source: string): Promise<Component> {
  const { Dialog } = await import('frappe-ui')
  const { code } = compileTemplate({
    source,
    id: 'editor-dialog',
    filename: 'index.vue',
    compilerOptions: { mode: 'function' },
  })
  const render = new Function('Vue', code)(Vue)
  const Stub = defineComponent({ inheritAttrs: false, render: () => h('div') })
  return defineComponent({
    components: { Dialog, DialogDescription, FormControl: Stub, Button: Stub },
    setup: () => ({
      showInsertManyDialog: ref(true),
      insertMany: reactive({ kind: 'row', count: 1 }),
      confirmInsertMany: () => {},
      customFormatDialog: reactive({ open: true, pattern: '#,##0.00' }),
      customFormatPreview: ref('1.00'),
      confirmCustomFormat: () => {},
      _refocusGridAfterDialog: () => {},
    }),
    render,
  })
}

describe('SheetEditor dialogs', () => {
  const dialogs = editorDialogs()

  it.each([
    ['Insert rows/columns', 'v-model:open="showInsertManyDialog"'],
    ['Custom number format', 'v-model:open="customFormatDialog.open"'],
  ])('%s has a description', async (_name, openBinding) => {
    const source = dialogs.find((dialog) => dialog.includes(openBinding))
    expect(source, `no <Dialog ${openBinding}> in index.vue`).toBeDefined()
    const warn = await openDialog(await fromTemplate(source ?? ''), {})
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
    expect(warn.mock.calls.filter((args) => String(args[0]).includes(MISSING))).toEqual([])
  })
})
