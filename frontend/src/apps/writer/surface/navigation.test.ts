import { describe, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'

import {
  resolveDocumentLeave,
  resolveDocumentUnload,
  useDocumentLeaveGuard,
  type DocumentSaveState,
} from './navigation'

describe('document leave decisions', () => {
  it('leaves a clean document without prompting', async () => {
    const confirmLeave = vi.fn(() => false)
    expect(
      await resolveDocumentLeave({
        state: () => 'clean',
        flush: vi.fn(),
        retainRecovery: vi.fn(),
        confirmLeave,
      }),
    ).toBe(true)
    expect(confirmLeave).not.toHaveBeenCalled()
  })

  it('waits for an active save and leaves when the flush becomes clean', async () => {
    let state: DocumentSaveState = 'saving'
    const flush = vi.fn(async () => {
      state = 'clean'
    })
    expect(
      await resolveDocumentLeave({
        state: () => state,
        flush,
        retainRecovery: vi.fn(),
        confirmLeave: vi.fn(() => false),
      }),
    ).toBe(true)
    expect(flush).toHaveBeenCalledOnce()
  })

  it('offers Stay or Leave and retains recovery for unsaved work', async () => {
    const retainRecovery = vi.fn()
    expect(
      await resolveDocumentLeave({
        state: () => 'unsaved',
        flush: vi.fn(),
        retainRecovery,
        confirmLeave: () => false,
      }),
    ).toBe(false)
    expect(retainRecovery).toHaveBeenCalledOnce()
  })
})

describe('closing the tab', () => {
  it('asks the browser to confirm and keeps a recovery copy while work is unsaved', () => {
    for (const state of ['unsaved', 'saving', 'failed'] as const) {
      const retainRecovery = vi.fn()
      const event = new Event('beforeunload', { cancelable: true })
      const guard = {
        state: () => state,
        retainRecovery,
      }
      resolveDocumentUnload(guard, event)
      expect([event.defaultPrevented, retainRecovery.mock.calls.length]).toEqual([true, 1])
    }
  })

  it("still asks when the recovery copy can't be written", () => {
    const event = new Event('beforeunload', { cancelable: true })
    function retainRecovery() {
      throw new DOMException('full', 'QuotaExceededError')
    }

    const guard = {
      state: () => 'unsaved' as const,
      retainRecovery,
    }

    expect(() => resolveDocumentUnload(guard, event)).toThrow()
    expect(event.defaultPrevented).toBe(true)
  })

  it('closes a clean document without asking', () => {
    const retainRecovery = vi.fn()
    const event = new Event('beforeunload', { cancelable: true })
    const guard = {
      state: () => 'clean' as const,
      retainRecovery,
    }
    resolveDocumentUnload(guard, event)
    expect([event.defaultPrevented, retainRecovery.mock.calls.length]).toEqual([false, 0])
  })
})

describe('closing the tab of a call that shows a document', () => {
  it('keeps unsaved work as a recovery copy without asking the person to stay', () => {
    const retainRecovery = vi.fn()
    const event = new Event('beforeunload', { cancelable: true })

    resolveDocumentUnload({ state: () => 'unsaved' as const, retainRecovery }, event, true)

    expect([event.defaultPrevented, retainRecovery.mock.calls.length]).toEqual([false, 1])
  })
})

describe('closing a focused document', () => {
  function closedWith(state: DocumentSaveState) {
    const retainRecovery = vi.fn()
    const guarded = {
      setup() {
        useDocumentLeaveGuard({ state: () => state, flush: vi.fn(), retainRecovery }, true)
        return () => h('div')
      },
    }
    const app = createApp(guarded)
    app.mount(document.createElement('div'))
    app.unmount()
    return retainRecovery
  }

  it('keeps a recovery copy of work that is not saved', () => {
    for (const state of ['unsaved', 'saving', 'failed'] as const) {
      expect(closedWith(state)).toHaveBeenCalledOnce()
    }
  })

  it('keeps nothing for a saved document', () => {
    expect(closedWith('clean')).not.toHaveBeenCalled()
  })
})
