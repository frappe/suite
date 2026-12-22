import { describe, expect, it, vi } from 'vitest'

import { createOpeningEdits } from './openingEdits'

function setup() {
  let isOpening = true
  let mayEdit = true
  const onDropped = vi.fn()
  const edits = createOpeningEdits({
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

  it('does not run them, and says so, when the sheet opens view only', () => {
    const { edits, onDropped, open } = setup()
    const run = vi.fn()
    edits.hold(run)()
    edits.hold(run)()

    open(false)
    expect(run).not.toHaveBeenCalled()
    expect(onDropped).toHaveBeenCalledOnce()
  })

  it('puts back what each edit was made on before running it', () => {
    let place = 'A1'
    const seen: string[] = []
    const edits = createOpeningEdits({
      isOpening: () => place !== 'open',
      mayEdit: () => true,
      onDropped: vi.fn(),
      remember: () => {
        const was = place
        return () => (place = was)
      },
    })
    const bold = edits.hold(() => seen.push(place))
    bold()
    place = 'C3'
    bold()
    place = 'open'
    edits.release()
    expect(seen).toEqual(['A1', 'C3'])
    expect(place).toBe('open')
  })

  it('says nothing when nothing waited', () => {
    const { onDropped, open } = setup()
    open(false)
    expect(onDropped).not.toHaveBeenCalled()
  })
})
