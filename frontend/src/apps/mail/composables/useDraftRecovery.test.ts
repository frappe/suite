import { beforeEach, describe, expect, it, vi } from 'vitest'

import { writeDraftCopy, type DraftCopy } from '@/apps/mail/utils/draftCopies'
import { TransportError } from '@/platform/transport'

import {
  createDraftCopy,
  leaveSavingDraft,
  noteThreadDraftsShown,
  recoverDraftCopies,
  takeDraftCopy,
  takeOverDraft,
} from './useDraftRecovery'

type OfferOptions = {
  description: string
}
const toast = vi.hoisted(() => ({
  warning: vi.fn<(message: string, options: OfferOptions) => string>(() => 'offer'),
  dismiss: vi.fn(),
}))
vi.mock('frappe-ui', () => ({ toast }))
vi.mock('@/apps/mail/utils/composables', () => ({ useComposeMail: vi.fn() }))
vi.mock('@/apps/mail/utils/inlineImages', () => ({
  processInlineImages: ({ html_body }: { html_body?: string }) => ({ html_body, attachments: [] }),
}))
const mutation = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({
  api: { mail: { messages: { create: 'create', updateDraft: 'updateDraft' } } },
  client: { mutation },
}))
const translate = (text: string, args: string[] = []) =>
  args.reduce((result, arg, index) => result.replace(`{${index}}`, arg), text)
vi.stubGlobal('__', translate)

const USER = 'maya@example.com'
const copy = (over: Partial<DraftCopy> = {}): DraftCopy => ({
  key: 'k1',
  user: USER,
  account: 'a1',
  ids: ['draft-2', 'draft-1'],
  savedAt: Date.now(),
  uploading: [],
  mail: {
    to: [{ email: 'dana@example.com' }],
    cc: [],
    bcc: [],
    subject: 'Hello',
    html_body: '<p>Hi</p>',
    quoted_content: '',
    attachments: [],
    in_reply_to: '',
    in_reply_to_id: '',
    forwarded_from_id: '',
  },
  ...over,
})
const offered = () => toast.warning.mock.calls

const failWith = (status: number, message = 'no') =>
  mutation.mockRejectedValue(new TransportError({ type: 'Error', message, status }))
const recover = (over: Partial<Parameters<typeof recoverDraftCopies>[0]> = {}) =>
  recoverDraftCopies({
    user: USER,
    accounts: ['a1'],
    openMinimised: () => false,
    onSaved: vi.fn(),
    ...over,
  })
const settled = () => new Promise((resolve) => setTimeout(resolve))

beforeEach(() => {
  localStorage.clear()
  for (const key of ['k1', 'a', 'b', 'c', 'd', 'e']) {
    takeOverDraft(key)
    createDraftCopy(() => ({ user: USER, account: 'a1', key })).drop()
  }
  toast.warning.mockClear()
  toast.dismiss.mockClear()
  mutation.mockReset()
  mutation.mockResolvedValue({ id: 'draft-3', status: 'Drafted', error: null })
})

describe('after a reload', () => {
  it('opens the newest minimised and saves the older ones without asking', async () => {
    writeDraftCopy(copy({ key: 'a', savedAt: Date.now() - 1000 }))
    writeDraftCopy(copy({ key: 'b' }))
    const openMinimised = vi.fn(() => true)
    const onSaved = vi.fn()
    await recover({ openMinimised, onSaved })
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce())

    expect(openMinimised).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ draft_key: 'b', restored: true }),
    )
    expect(mutation).toHaveBeenCalledExactlyOnceWith(
      'updateDraft',
      expect.objectContaining({
        id: 'draft-2',
        draft_key: 'a',
        account: 'a1',
        html_body: '<p>Hi</p>',
        submit: false,
      }),
      expect.anything(),
    )
    expect(Object.keys(localStorage)).toEqual([expect.stringMatching(/:b$/)])
    expect(toast.warning).not.toHaveBeenCalled()
  })

  it('opens the draft written last, not the one whose save was tried last', async () => {
    vi.useFakeTimers()
    const keep = (key: string, subject: string) => {
      const kept = createDraftCopy(() => ({ user: USER, account: 'a1', key }))
      return () => kept.keep({ mail: { ...copy().mail, subject }, ids: [], uploading: [] })
    }
    const older = keep('a', 'Older')
    const newer = keep('b', 'Newer')
    for (const write of [older, newer, older]) {
      vi.advanceTimersByTime(1000)
      write()
    }
    vi.useRealTimers()
    const openMinimised = vi.fn(() => true)
    await recover({ openMinimised })
    expect(openMinimised).toHaveBeenCalledWith(expect.objectContaining({ subject: 'Newer' }))
  })

  it('saves the newest itself where no window can open, though a lock is slow to let go', async () => {
    writeDraftCopy(copy())
    let isHeld = false
    vi.stubGlobal('navigator', {
      ...navigator,
      onLine: true,
      locks: {
        query: async () => ({ held: [] }),
        request: async (
          name: string,
          _options: LockOptions,
          take: (lock: Lock | null) => Promise<void> | undefined,
        ) => {
          if (isHeld) return take(null)
          isHeld = true
          await take({ name, mode: 'exclusive' })
          await settled()
          isHeld = false
        },
      },
    })
    const onSaved = vi.fn()
    await recover({ onSaved })
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledOnce())
    vi.unstubAllGlobals()
    vi.stubGlobal('__', translate)
  })

  it('makes a draft of one the server never had', async () => {
    writeDraftCopy(copy({ ids: [], mail: { ...copy().mail, in_reply_to_id: 'm1' } }))
    await recover()
    await settled()
    expect(mutation).toHaveBeenCalledExactlyOnceWith(
      'create',
      expect.objectContaining({ in_reply_to_id: 'm1', save_as_draft: true, draft_key: 'k1' }),
      expect.anything(),
    )
  })

  it('keeps trying, copy in hand, while the server is down', async () => {
    vi.useFakeTimers()
    failWith(503)
    writeDraftCopy(copy())
    const onSaved = vi.fn()
    await recover({ onSaved })
    await vi.advanceTimersByTimeAsync(0)
    expect(localStorage.length).toBe(1)
    expect(toast.warning).not.toHaveBeenCalled()

    mutation.mockResolvedValue({ id: 'draft-3', status: 'Drafted', error: null })
    await vi.advanceTimersByTimeAsync(2000)
    expect(onSaved).toHaveBeenCalledOnce()
    expect(localStorage.length).toBe(0)
    vi.useRealTimers()
  })

  it.each([404, 417])('stops, and keeps the copy, when saving cannot work (%i)', async (status) => {
    vi.useFakeTimers()
    failWith(status, 'Too large')
    writeDraftCopy(copy())
    await recover()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(mutation).toHaveBeenCalledOnce()
    expect(localStorage.length).toBe(1)
    vi.useRealTimers()
  })

  it('says which files did not come along', async () => {
    writeDraftCopy(copy({ uploading: ['brief.pdf'] }))
    await recover({ openMinimised: () => true })
    expect(offered()[0][1].description).toContain('brief.pdf')
  })

  it('waits for the open conversation, and leaves it the draft it shows', async () => {
    writeDraftCopy(copy({ lastSavedAt: '2026-12-29T09:00:00Z' }))
    const openMinimised = vi.fn(() => true)
    const recovering = recover({ isThreadOpen: true, openMinimised })
    await settled()
    expect(openMinimised).not.toHaveBeenCalled()

    expect(takeDraftCopy({ user: USER, account: 'a1', id: 'draft-2' })).toMatchObject({
      html_body: '<p>Hi</p>',
      draft_key: 'k1',
      restored: true,
      saved_at: '2026-12-29T09:00:00Z',
    })
    noteThreadDraftsShown()
    await recovering
    expect(openMinimised).not.toHaveBeenCalled()
    expect(mutation).not.toHaveBeenCalled()
  })

  it('leaves the draft to the other tab that is already opening it', async () => {
    writeDraftCopy(copy())
    vi.stubGlobal('navigator', {
      ...navigator,
      locks: {
        query: async () => ({ held: [] }),
        request: async (_name: string, _options: LockOptions, take: (lock: null) => void) =>
          take(null),
      },
    })
    const openMinimised = vi.fn(() => true)
    await recover({ openMinimised })
    expect(openMinimised).not.toHaveBeenCalled()
    expect(mutation).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
    vi.stubGlobal('__', translate)
  })

  it("leaves other people's and other accounts' copies alone", async () => {
    writeDraftCopy(copy({ user: 'sam@example.com' }))
    writeDraftCopy(copy({ key: 'k2', account: 'gone-account' }))
    await recover()
    expect(mutation).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(2)
  })

  it('does not open a draft on the copy another tab is still saving', async () => {
    writeDraftCopy(copy())
    const held = [{ name: 'suite.mail.draftCopy.v1:k1' }]
    vi.stubGlobal('navigator', { ...navigator, locks: { query: async () => ({ held }) } })
    const opened = () => takeDraftCopy({ user: USER, account: 'a1', id: 'draft-2' })
    window.dispatchEvent(new Event('focus'))
    await settled()
    expect(opened()).toBeUndefined()

    held.pop()
    window.dispatchEvent(new Event('focus'))
    await settled()
    expect(opened()).toMatchObject({ html_body: '<p>Hi</p>' })
    vi.unstubAllGlobals()
    vi.stubGlobal('__', translate)
  })

  it('makes a new draft of words that a send already out did not carry', async () => {
    writeDraftCopy(copy())
    mutation.mockResolvedValueOnce({
      id: 'sent-1',
      status: 'Submitted',
      error: null,
      sent_other_words: true,
    })
    await recover()
    await settled()
    expect(mutation).toHaveBeenLastCalledWith(
      'create',
      expect.objectContaining({ html_body: '<p>Hi</p>', save_as_draft: true }),
      expect.anything(),
    )
    expect(mutation.mock.lastCall?.[1].draft_key).not.toBe('k1')
    expect(offered()).toEqual([['Message sent without your last changes', expect.anything()]])
    expect(localStorage.length).toBe(0)
  })

  it('leaves a copy a live composer still holds', async () => {
    writeDraftCopy(copy())
    vi.stubGlobal('navigator', {
      ...navigator,
      locks: { query: async () => ({ held: [{ name: 'suite.mail.draftCopy.v1:k1' }] }) },
    })
    await recover()
    expect(mutation).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
    vi.stubGlobal('__', translate)
  })
})

it('stops an earlier writer of the draft once a composer takes it over', () => {
  const stop = vi.fn()
  leaveSavingDraft('k1', stop)
  takeOverDraft('k1')
  takeOverDraft('k1')
  expect(stop).toHaveBeenCalledOnce()
})
