import { describe, expect, it } from 'vitest'
import { createApp, defineComponent, h } from 'vue'

import { useListSelection } from './useListSelection'

const KEYS = ['a:1', 'b:1', 'a:2', 'b:2', 'a:3']
const GROUPS = { today: ['a:1', 'b:1'], earlier: ['a:2', 'b:2', 'a:3'] } satisfies Record<
  string,
  string[]
>

const mountSelection = (selectable?: (key: string) => boolean) => {
  let selection!: ReturnType<typeof useListSelection>
  const app = createApp(
    defineComponent({
      setup() {
        selection = useListSelection({
          keys: () => KEYS,
          groupKeys: (key) => GROUPS[key],
          selectable,
        })
        return () => h('div')
      },
    }),
  )
  app.mount(document.createElement('div'))
  return { selection, wrapper: app }
}

const pressShift = (down: boolean) =>
  window.dispatchEvent(
    new KeyboardEvent(down ? 'keydown' : 'keyup', { key: 'Shift', shiftKey: down }),
  )

describe('useListSelection', () => {
  it('keeps the same thread id in two accounts apart', () => {
    const { selection, wrapper } = mountSelection()
    selection.toggleSelect(['a:1'], true)
    expect(selection.selections.value).toEqual(['a:1'])
    expect(selection.isGroupSelected('today')).toBe(false)
    wrapper.unmount()
  })

  it('ticks a whole day from its header, and shows it ticked', () => {
    const { selection, wrapper } = mountSelection()
    selection.toggleSelect(GROUPS.today, true)
    expect(selection.isGroupSelected('today')).toBe(true)
    expect(selection.isStackSelected(['a:1', 'b:1'])).toBe(true)
    expect(selection.isAllSelected.value).toBe(false)
    wrapper.unmount()
  })

  it('selects all and clears all', () => {
    const { selection, wrapper } = mountSelection()
    selection.toggleSelectAll(true)
    expect(selection.isAllSelected.value).toBe(true)
    selection.resetSelections()
    expect(selection.selections.value).toEqual([])
    wrapper.unmount()
  })

  it('ticks the range from the last tick on a shift-click', () => {
    const { selection, wrapper } = mountSelection()
    selection.toggleSelect(['b:1'], true)
    pressShift(true)
    selection.toggleSelect(['b:2'], true)
    pressShift(false)
    expect(selection.selections.value.sort()).toEqual(['a:2', 'b:1', 'b:2'])
    wrapper.unmount()
  })

  it('ticks only the clicked thread once Shift is released', () => {
    const { selection, wrapper } = mountSelection()
    selection.toggleSelect(['a:1'], true)
    selection.toggleSelect(['a:3'], true)
    expect(selection.selections.value).toEqual(['a:1', 'a:3'])
    wrapper.unmount()
  })

  it('ticks a run from where Shift+arrow began, and unticks one row a step on turning back', () => {
    const { selection, wrapper } = mountSelection()
    selection.moveCursor(['b:1'], ['a:2'], true)
    selection.moveCursor(['a:2'], ['b:2'], true)
    expect(selection.selections.value.sort()).toEqual(['a:2', 'b:1', 'b:2'])

    selection.moveCursor(['b:2'], ['a:2'], true)
    expect(selection.selections.value.sort()).toEqual(['a:2', 'b:1'])

    selection.moveCursor(['a:2'], ['b:1'], true)
    selection.moveCursor(['b:1'], ['a:1'], true)
    expect(selection.selections.value.sort()).toEqual(['a:1', 'b:1'])
    wrapper.unmount()
  })

  it('keeps what was ticked before the run began', () => {
    const { selection, wrapper } = mountSelection()
    selection.toggleSelect(['a:3'], true)
    selection.moveCursor(['a:1'], ['b:1'], true)
    selection.moveCursor(['b:1'], ['a:1'], true)
    expect(selection.selections.value.sort()).toEqual(['a:1', 'a:3'])
    wrapper.unmount()
  })

  it('measures a Shift step from the anchor after the cursor moved without Shift', () => {
    const { selection, wrapper } = mountSelection()
    selection.moveCursor(['a:1'], ['b:1'], true)
    selection.moveCursor(['b:1'], ['a:2'], true)
    selection.moveCursor(['a:2'], ['b:2'], true)
    selection.moveCursor(['b:2'], ['a:2'], false)
    selection.moveCursor(['a:2'], ['b:1'], true)
    expect(selection.selections.value.sort()).toEqual(['a:1', 'b:1'])
    wrapper.unmount()
  })

  it('starts a new run at the cursor after a tick by hand', () => {
    const { selection, wrapper } = mountSelection()
    selection.moveCursor(['a:1'], ['b:1'], true)
    selection.toggleSelect(['b:2'], true)
    selection.moveCursor(['b:2'], ['a:3'], true)
    expect(selection.selections.value.sort()).toEqual(['a:1', 'a:3', 'b:1', 'b:2'])
    wrapper.unmount()
  })

  it('takes every thread a stack or a day stands for', () => {
    const { selection, wrapper } = mountSelection()
    selection.moveCursor(['b:1'], GROUPS.earlier, true)
    expect(selection.selections.value.sort()).toEqual(['a:2', 'a:3', 'b:1', 'b:2'])
    wrapper.unmount()
  })

  it('leaves out a locked conversation from a day, a run and select all', () => {
    const { selection, wrapper } = mountSelection((key) => key !== 'b:2')
    selection.toggleSelect(GROUPS.earlier, true)
    expect(selection.selections.value.sort()).toEqual(['a:2', 'a:3'])
    expect(selection.isGroupSelected('earlier')).toBe(true)

    selection.resetSelections()
    selection.moveCursor(['a:2'], ['a:3'], true)
    expect(selection.selections.value.sort()).toEqual(['a:2', 'a:3'])

    selection.toggleSelectAll(true)
    expect(selection.selections.value.sort()).toEqual(['a:1', 'a:2', 'a:3', 'b:1'])
    expect(selection.isAllSelected.value).toBe(true)
    wrapper.unmount()
  })
})
