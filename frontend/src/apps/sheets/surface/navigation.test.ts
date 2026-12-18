import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveDocumentLeave } from './navigation'

const ui = vi.hoisted(() => ({ confirm: vi.fn() }))
vi.mock('@/platform/feedback', () => ({ confirm: ui.confirm }))

const options = (state: 'clean' | 'saving' | 'unsaved' | 'failed') => ({
  state: () => state,
  flush: vi.fn(async () => {}),
  retainRecovery: vi.fn(),
})

beforeEach(() => {
  ui.confirm.mockReset()
  vi.stubGlobal(
    'confirm',
    vi.fn(() => true),
  )
})

describe('leaving a sheet with unsaved changes', () => {
  it('leaves a clean sheet without asking', async () => {
    expect(await resolveDocumentLeave(options('clean'))).toBe(true)
    expect(ui.confirm).not.toHaveBeenCalled()
  })

  it('keeps the recovery copy, then asks with a frappe-ui dialog', async () => {
    ui.confirm.mockResolvedValue(true)
    const opts = options('unsaved')
    expect(await resolveDocumentLeave(opts)).toBe(true)
    expect(opts.retainRecovery).toHaveBeenCalledOnce()
    expect(window.confirm).not.toHaveBeenCalled()
    const args = ui.confirm.mock.calls[0]![0]
    expect(args.title).toBe('Leave this spreadsheet?')
    expect(args.message).toBe('Your latest changes are kept as a recovery copy.')
  })

  it('stays when the dialog is cancelled or dismissed', async () => {
    ui.confirm.mockResolvedValue(false)
    expect(await resolveDocumentLeave(options('failed'))).toBe(false)
  })

  it('opens one dialog when a second leave starts while it is showing', async () => {
    let answer!: (v: boolean) => void
    ui.confirm.mockReturnValue(new Promise<boolean>((resolve) => (answer = resolve)))
    const first = resolveDocumentLeave(options('unsaved'))
    const second = resolveDocumentLeave(options('unsaved'))
    await vi.waitFor(() => expect(ui.confirm).toHaveBeenCalled())
    answer(true)
    expect(await Promise.all([first, second])).toEqual([true, true])
    expect(ui.confirm).toHaveBeenCalledOnce()
  })
})
