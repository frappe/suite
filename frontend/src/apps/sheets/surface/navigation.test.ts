import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveDocumentLeave } from './navigation'

const ui = vi.hoisted(() => ({ confirm: vi.fn() }))
vi.mock('frappe-ui', () => ({ dialog: { confirm: ui.confirm } }))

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
    const opts = options('unsaved')
    const leaving = resolveDocumentLeave(opts)
    await vi.waitFor(() => expect(ui.confirm).toHaveBeenCalledOnce())
    expect(opts.retainRecovery).toHaveBeenCalledOnce()
    expect(window.confirm).not.toHaveBeenCalled()
    const args = ui.confirm.mock.calls[0]![0]
    expect(args.message).toBe(
      'Your latest changes are kept as a recovery copy. Leave this spreadsheet?',
    )
    args.onConfirm()
    expect(await leaving).toBe(true)
  })

  it('stays when the dialog is cancelled or dismissed', async () => {
    const leaving = resolveDocumentLeave(options('failed'))
    await vi.waitFor(() => expect(ui.confirm).toHaveBeenCalledOnce())
    ui.confirm.mock.calls[0]![0].onCancel()
    expect(await leaving).toBe(false)
  })
})
