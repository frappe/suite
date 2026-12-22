import { describe, expect, it, vi } from 'vitest'

import { useOpeningEdits } from './useOpeningEdits'

function setup() {
  let isOpening = true
  let mayEdit = true
  const onDropped = vi.fn()
  const edits = useOpeningEdits({
    isOpening: () => isOpening,
    mayEdit: () => mayEdit,
    onDropped,
  })
  const open = (canEdit: boolean) => {
    isOpening = false
    mayEdit = canEdit
    edits.release()
  }
  return { edits, onDropped, open }
}

describe('edits made while a sheet opens', () => {
  it('waits, then runs them in order with what was typed once the sheet opens', () => {
    const { edits, open } = setup()
    const typed: string[] = []
    const type = edits.hold((cell: string, text: string) => typed.push(`${cell}=${text}`))

    type('A1', 'apples')
    type('A2', 'pears')
    expect(typed).toEqual([])

    open(true)
    expect(typed).toEqual(['A1=apples', 'A2=pears'])
  })

  it('runs an edit at once when the sheet is already open', () => {
    const { edits, open } = setup()
    open(true)
    const run = vi.fn(() => 'done')

    expect(edits.hold(run)('B2')).toBe('done')
    expect(run).toHaveBeenCalledWith('B2')
  })

  it('does not run them, and says how many, when the sheet opens view only', () => {
    const { edits, onDropped, open } = setup()
    const run = vi.fn()
    edits.hold(run)()
    edits.hold(run)()

    open(false)
    expect(run).not.toHaveBeenCalled()
    expect(onDropped).toHaveBeenCalledExactlyOnceWith(2)
  })

  it('says nothing when nothing waited', () => {
    const { onDropped, open } = setup()
    open(false)
    expect(onDropped).not.toHaveBeenCalled()
  })
})
