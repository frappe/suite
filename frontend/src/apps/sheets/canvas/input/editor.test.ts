import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createEditor, type EditorOptions, type EditorOverlay, type LeaveMove } from './editor.js'

function setup(over: Partial<EditorOptions> = {}) {
  document.body.innerHTML = ''
  const el = document.createElement('textarea')
  document.body.appendChild(el)
  const overlay: EditorOverlay = {
    el,
    position: vi.fn(),
    show(v) {
      el.value = v
      el.focus()
      el.setSelectionRange(v.length, v.length)
    },
    hide: vi.fn(() => {
      el.value = ''
    }),
    getValue: () => el.value,
  }
  let keyPicking = false
  const picker = {
    isKeyPicking: () => keyPicking,
    keyStart: vi.fn(() => {
      keyPicking = true
    }),
    keyMove: vi.fn(),
    keyCommit: vi.fn(() => {
      keyPicking = false
    }),
    keyCancel: vi.fn(() => {
      keyPicking = false
    }),
    clear: vi.fn(),
  }
  const autocomplete = { update: vi.fn(), hide: vi.fn(), handleKey: vi.fn(() => false) }
  const commits: string[] = []
  const moves: LeaveMove[] = []
  const opts: EditorOptions = {
    overlay,
    picker,
    autocomplete,
    activeCell: () => ({ r: 2, c: 3 }),
    selectMaster: vi.fn(),
    cellRect: () => ({ x: 10, y: 20, w: 100, h: 21 }),
    formatAt: () => ({}),
    getZoom: () => 2,
    canEdit: () => true,
    isCellEditable: () => true,
    onBlockedEdit: vi.fn(),
    collapseSelection: vi.fn(),
    ensureVisible: vi.fn(),
    onInput: vi.fn(),
    onCommit: (v) => {
      commits.push(v)
    },
    hasFinalValue: () => true,
    onCancel: vi.fn(),
    leave: (m) => {
      moves.push(m)
    },
    focusGrid: vi.fn(),
    render: vi.fn(),
    ...over,
  }
  const editor = createEditor(opts)
  const press = (key: string, init: KeyboardEventInit = {}) =>
    el.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
    )
  const type = (value: string) => {
    el.value = value
    el.setSelectionRange(value.length, value.length)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  return { editor, el, opts, overlay, picker, autocomplete, commits, moves, press, type }
}

describe('opening', () => {
  it('shows the value, pins the textarea to the cell at its zoom and collapses the selection', () => {
    const h = setup()
    h.editor.open('hi')
    expect(h.editor.isOpen()).toBe(true)
    expect(h.el.value).toBe('hi')
    expect(h.overlay.position).toHaveBeenCalledWith(10, 20, 100, 21, {}, 2)
    expect(h.opts.collapseSelection).toHaveBeenCalled()
    expect(h.opts.ensureVisible).toHaveBeenCalledWith(2, 3)
    expect(h.opts.onInput).toHaveBeenCalledWith('hi')
  })

  it('stays closed for a viewer', () => {
    const h = setup({ canEdit: () => false })
    h.editor.open('x')
    expect(h.editor.isOpen()).toBe(false)
  })

  it('reports a protected cell instead of opening', () => {
    const h = setup({ isCellEditable: () => false })
    h.editor.open('x')
    expect(h.editor.isOpen()).toBe(false)
    expect(h.opts.onBlockedEdit).toHaveBeenCalled()
  })

  it('keeps a number right-aligned when editing it in place', () => {
    const fmt = { drawnAlign: 'right' }
    const alignOn = (value: string, mode?: 'edit') => {
      const h = setup({ formatAt: () => fmt })
      h.editor.open(value, mode)
      return vi.mocked(h.overlay.position).mock.calls[0][4].align
    }
    expect(alignOn('1234', 'edit')).toBe('right')
    expect(alignOn('5')).toBeUndefined()
    expect(alignOn('=A1*2', 'edit')).toBeUndefined()
  })

  it("uses the cell's own alignment over the automatic one", () => {
    const h = setup({ formatAt: () => ({ align: 'center', drawnAlign: 'right' }) })
    h.editor.open('7')
    expect(vi.mocked(h.overlay.position).mock.calls[0][4].align).toBe('center')
  })

  it('reposition is a no-op while closed', () => {
    const h = setup()
    h.editor.reposition()
    expect(h.overlay.position).not.toHaveBeenCalled()
  })
})

describe('keys', () => {
  let h: ReturnType<typeof setup>
  beforeEach(() => {
    h = setup()
  })

  it('Enter commits and moves down', () => {
    h.editor.open('')
    h.type('42')
    h.press('Enter')
    expect(h.commits).toEqual(['42'])
    expect(h.moves).toEqual([{ kind: 'enter' }])
    expect(h.editor.isOpen()).toBe(false)
    expect(h.opts.focusGrid).toHaveBeenCalled()
  })

  it.each(['ctrlKey', 'metaKey', 'altKey', 'shiftKey'] as const)(
    '%s+Enter replaces the selection with a newline and keeps editing',
    (mod) => {
      h.editor.open('abcd')
      h.el.setSelectionRange(1, 3)
      h.press('Enter', { [mod]: true })
      expect(h.el.value).toBe('a\nd')
      expect(h.el.selectionStart).toBe(2)
      expect(h.el.selectionEnd).toBe(2)
      expect(h.commits).toEqual([])
      expect(h.moves).toEqual([])
      expect(h.editor.isOpen()).toBe(true)
    },
  )

  it('Tab and Shift+Tab commit and move sideways', () => {
    h.editor.open('a')
    h.press('Tab')
    h.editor.open('b')
    h.press('Tab', { shiftKey: true })
    expect(h.moves).toEqual([
      { kind: 'tab', back: false },
      { kind: 'tab', back: true },
    ])
  })

  it('Escape cancels without committing', () => {
    h.editor.open('draft')
    h.press('Escape')
    expect(h.commits).toEqual([])
    expect(h.opts.onCancel).toHaveBeenCalled()
    expect(h.editor.isOpen()).toBe(false)
  })

  it('in enter mode an arrow commits plain text and moves', () => {
    h.editor.open('5')
    h.press('ArrowRight')
    expect(h.commits).toEqual(['5'])
    expect(h.moves).toEqual([{ kind: 'arrow', dr: 0, dc: 1 }])
  })

  it('in edit mode arrows are left to the caret', () => {
    h.editor.open('5', 'edit')
    h.press('ArrowRight')
    expect(h.commits).toEqual([])
    expect(h.editor.isOpen()).toBe(true)
  })

  it('in a formula an arrow starts a pick, the next one moves it', () => {
    h.editor.open('=')
    h.press('ArrowDown')
    expect(h.picker.keyStart).toHaveBeenCalledWith(h.el, 1, 0, false)
    h.press('ArrowDown', { shiftKey: true })
    expect(h.picker.keyMove).toHaveBeenCalledWith(1, 0, true, false)
    expect(h.commits).toEqual([])
  })

  it('in a formula where no reference can go, an arrow moves the caret', () => {
    h.editor.open('=SUM')
    const notCancelled = h.el.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }),
    )
    expect(notCancelled).toBe(true)
    expect(h.picker.keyStart).not.toHaveBeenCalled()
    expect(h.commits).toEqual([])
    expect(h.editor.isOpen()).toBe(true)
  })

  it('Escape while picking cancels the pick and keeps editing', () => {
    h.editor.open('=')
    h.press('ArrowDown')
    h.press('Escape')
    expect(h.picker.keyCancel).toHaveBeenCalled()
    expect(h.editor.isOpen()).toBe(true)
  })

  it('typing ( in a formula auto-closes it', () => {
    h.editor.open('=SUM')
    h.press('(')
    expect(h.el.value).toBe('=SUM()')
    expect(h.el.selectionStart).toBe(5)
  })

  it('a key the autocomplete used goes no further', () => {
    h.autocomplete.handleKey.mockReturnValueOnce(true)
    h.editor.open('=SU')
    h.press('Enter')
    expect(h.commits).toEqual([])
    expect(h.editor.isOpen()).toBe(true)
  })

  it('typing feeds the host and the autocomplete', () => {
    h.editor.open('')
    h.type('=S')
    expect(h.opts.onInput).toHaveBeenLastCalledWith('=S')
    expect(h.autocomplete.update).toHaveBeenLastCalledWith('=S', 2)
  })
})

describe('switching modes', () => {
  let h: ReturnType<typeof setup>
  beforeEach(() => {
    h = setup()
  })

  it('F2 in enter mode hands the arrows to the caret', () => {
    h.editor.open('=')
    h.press('F2')
    h.press('ArrowDown')
    expect(h.picker.keyStart).not.toHaveBeenCalled()
    expect(h.editor.isOpen()).toBe(true)
  })

  it('F2 again goes back to picking references', () => {
    h.editor.open('=', 'edit')
    h.press('F2')
    h.press('ArrowDown')
    expect(h.picker.keyStart).toHaveBeenCalledWith(h.el, 1, 0, false)
  })

  it('F2 while picking keeps the reference and ends the pick', () => {
    h.editor.open('=')
    h.press('ArrowDown')
    h.press('F2')
    expect(h.picker.keyCommit).toHaveBeenCalled()
    h.press('ArrowDown')
    expect(h.picker.keyMove).not.toHaveBeenCalled()
  })

  it('Shift+F2 does not switch modes', () => {
    h.editor.open('5')
    h.press('F2', { shiftKey: true })
    h.press('ArrowRight')
    expect(h.commits).toEqual(['5'])
  })

  it('a click in the text switches to edit mode', () => {
    h.editor.open('5')
    h.el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    h.press('ArrowRight')
    expect(h.commits).toEqual([])
    expect(h.editor.isOpen()).toBe(true)
  })
})

describe('blur', () => {
  it('commits what was typed', () => {
    const h = setup()
    h.editor.open('')
    h.type('x')
    h.el.dispatchEvent(new Event('blur'))
    expect(h.commits).toEqual(['x'])
    expect(h.editor.isOpen()).toBe(false)
  })

  it('does nothing once already committed', () => {
    const h = setup()
    h.editor.open('x')
    h.editor.commit()
    h.el.dispatchEvent(new Event('blur'))
    expect(h.commits).toEqual(['x'])
  })
})

describe('closing after a commit', () => {
  function held(over: Partial<EditorOptions> = {}) {
    let final = false
    const h = setup({ hasFinalValue: () => final, ...over })
    return { ...h, makeFinal: () => (final = true) }
  }

  it.each([
    ['Enter', (h: ReturnType<typeof setup>) => h.press('Enter')],
    ['Tab', (h: ReturnType<typeof setup>) => h.press('Tab')],
    ['a click away', (h: ReturnType<typeof setup>) => h.el.dispatchEvent(new Event('blur'))],
  ])('after %s the editor stays until the cell has its final value', (_, leave) => {
    const h = held()
    h.editor.open('')
    h.type('1234')
    leave(h)
    expect(h.commits).toEqual(['1234'])
    expect(h.editor.isOpen()).toBe(false)
    h.editor.afterRender()
    expect(h.overlay.hide).not.toHaveBeenCalled()
    expect(h.el.style.pointerEvents).toBe('none')
    h.makeFinal()
    h.editor.afterRender()
    expect(h.overlay.hide).toHaveBeenCalledTimes(1)
    expect(h.el.style.pointerEvents).toBe('')
  })

  it('hides on the first paint when the value is already final', () => {
    const h = setup({ hasFinalValue: () => true })
    h.editor.open('same')
    h.press('Enter')
    h.editor.afterRender()
    expect(h.overlay.hide).toHaveBeenCalledTimes(1)
  })

  it('a reference pick that repaints as it ends does not close the editor early', () => {
    let editor: ReturnType<typeof setup>['editor'] | null = null
    let written = false
    const h = setup({
      render: () => editor?.afterRender(),
      onCommit: () => {
        written = true
      },
      hasFinalValue: () => !written,
    })
    editor = h.editor
    vi.mocked(h.picker.clear).mockImplementation(() => h.opts.render())
    h.editor.open('=')
    h.type('=A1')
    h.press('Enter')
    expect(h.overlay.hide).not.toHaveBeenCalled()
  })

  it('hides at once when the grid is cleared for another sheet', () => {
    const h = held()
    h.editor.open('1')
    h.press('Enter')
    h.editor.releaseOverlay()
    expect(h.overlay.hide).toHaveBeenCalledTimes(1)
    h.makeFinal()
    h.editor.afterRender()
    expect(h.overlay.hide).toHaveBeenCalledTimes(1)
  })

  it('gives up waiting after a short limit', () => {
    vi.useFakeTimers()
    try {
      const h = held()
      h.editor.open('=SLOW()')
      h.press('Enter')
      vi.advanceTimersByTime(199)
      expect(h.overlay.hide).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1)
      expect(h.overlay.hide).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('hides at once when the text was never shown', () => {
    const h = held()
    h.editor.open('12/11/2026')
    h.editor.commit(false)
    expect(h.overlay.hide).toHaveBeenCalledTimes(1)
  })

  it('opening again in the meantime keeps the new editor', () => {
    vi.useFakeTimers()
    try {
      const h = held()
      h.editor.open('1')
      h.press('Enter')
      h.editor.open('2')
      h.makeFinal()
      h.editor.afterRender()
      vi.advanceTimersByTime(500)
      expect(h.overlay.hide).not.toHaveBeenCalled()
      expect(h.el.value).toBe('2')
      expect(h.el.style.pointerEvents).toBe('')
    } finally {
      vi.useRealTimers()
    }
  })

  it('stays on its own cell, in the same look, when the grid scrolls', () => {
    let active = { r: 2, c: 3 }
    let drawnAlign = 'left'
    const h = held({
      activeCell: () => active,
      cellRect: (r) => ({ x: 10, y: r * 21, w: 100, h: 21 }),
      formatAt: () => ({ drawnAlign }),
    })
    h.editor.open('5', 'edit')
    h.press('Enter')
    active = { r: 3, c: 3 }
    drawnAlign = 'right'
    vi.mocked(h.overlay.position).mockClear()
    h.editor.reposition()
    expect(h.overlay.position).toHaveBeenCalledWith(
      10,
      42,
      100,
      21,
      { drawnAlign: 'left', align: 'left' },
      2,
    )
  })
})

describe('F4 while typing a formula', () => {
  it('toggles $ on the reference at the caret, A1 → $A$1 → A$1', () => {
    const h = setup()
    h.editor.open('=A1*2', 'edit')
    h.el.setSelectionRange(3, 3)
    h.press('F4')
    expect(h.el.value).toBe('=$A$1*2')
    expect(h.el.selectionStart).toBe(5)
    expect(h.opts.onInput).toHaveBeenLastCalledWith('=$A$1*2')
    h.press('F4')
    expect(h.el.value).toBe('=A$1*2')
    expect(h.editor.isOpen()).toBe(true)
  })

  it('ends a keyboard pick first, then toggles the picked reference', () => {
    const h = setup()
    h.editor.open('=')
    h.press('ArrowDown')
    expect(h.picker.isKeyPicking()).toBe(true)
    h.el.value = '=D4'
    h.el.setSelectionRange(3, 3)
    h.press('F4')
    expect(h.picker.keyCommit).toHaveBeenCalled()
    expect(h.el.value).toBe('=$D$4')
  })

  it('does nothing in plain text', () => {
    const h = setup()
    h.editor.open('A1', 'edit')
    h.press('F4')
    expect(h.el.value).toBe('A1')
  })
})
