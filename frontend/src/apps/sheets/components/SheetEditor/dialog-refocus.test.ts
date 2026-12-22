import { describe, expect, it } from 'vitest'
import { parse, type SFCTemplateBlock } from 'vue/compiler-sfc'

import editorSource from './index.vue?raw'

type TemplateNodes = NonNullable<SFCTemplateBlock['ast']>['children']

function dialogs() {
  const found: { tag: string; afterLeave: string | null }[] = []
  const walk = (nodes: TemplateNodes) => {
    for (const node of nodes) {
      if (!('tag' in node)) continue
      if (node.tag.endsWith('Dialog')) {
        const on = node.props.find(
          (p) =>
            p.type === 7 && p.name === 'on' && p.arg?.type === 4 && p.arg.content === 'after-leave',
        )
        const exp = on && on.type === 7 && on.exp?.type === 4 ? on.exp.content : null
        found.push({ tag: node.tag, afterLeave: exp })
      }
      walk(node.children)
    }
  }
  walk(parse(editorSource).descriptor.template?.ast?.children ?? [])
  return found
}

describe('dialogs in the sheet editor', () => {
  it('hand focus back to the grid once they close, so typing goes into cells', () => {
    const list = dialogs()
    expect(list.map((d) => d.tag)).toEqual(
      expect.arrayContaining([
        'ChartDialog',
        'PivotDialog',
        'NamedRangesDialog',
        'HyperlinkDialog',
        'ValidationDialog',
        'ConditionalFormatDialog',
        'SortDialog',
      ]),
    )
    const missing = list.filter((d) => d.afterLeave !== '_refocusGridAfterDialog').map((d) => d.tag)
    expect(missing).toEqual([])
  })
})
