import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clearDraftCopies,
  DRAFT_COPY_MAX_AGE_MS,
  heldDraftCopyKeys,
  listDraftCopies,
  removeDraftCopy,
  writeDraftCopy,
  type DraftCopy,
} from './draftCopies'

const copy = (over: Partial<DraftCopy> = {}): DraftCopy => ({
  key: 'k1',
  user: 'maya@example.com',
  account: 'a1',
  ids: ['draft-2', 'draft-1'],
  savedAt: Date.now(),
  uploading: [],
  mail: {
    to: [],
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

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

const settled = () => new Promise((resolve) => setTimeout(resolve, 20))
const afterRestart = async () => {
  await settled()
  vi.resetModules()
  const { restoreDraftCopies } = await import('./draftCopies')
  await restoreDraftCopies()
  return listDraftCopies('maya@example.com')
}

describe('after the browser is killed before it wrote out localStorage', () => {
  beforeEach(async () => {
    const theirs = copy({ user: 'sam@example.com' })
    for (const left of [copy(), copy({ key: 'k2' }), theirs])
      removeDraftCopy(left.user, left.account, left.key)
    await settled()
  })

  it('brings back a copy that is gone', async () => {
    writeDraftCopy(copy())
    localStorage.clear()
    expect(await afterRestart()).toMatchObject([{ key: 'k1', mail: { html_body: '<p>Hi</p>' } }])
  })

  it('takes whichever words are newer', async () => {
    const now = Date.now()
    const withWords = (key: string, html_body: string, savedAt: number) =>
      copy({ key, savedAt, mail: { ...copy().mail, html_body } })
    writeDraftCopy(withWords('k1', 'early', now - 10))
    writeDraftCopy(withWords('k2', 'early', now - 10))
    const early = Object.entries({ ...localStorage })
    writeDraftCopy(withWords('k1', 'late', now))
    early.forEach(([key, raw]) => localStorage.setItem(key, raw))
    const k2 = Object.keys(localStorage).find((key) => key.endsWith(':k2'))!
    localStorage.setItem(k2, JSON.stringify(withWords('k2', 'late', now)))

    expect((await afterRestart()).map((c) => c.mail.html_body)).toEqual(['late', 'late'])
  })

  it('leaves saved, discarded and signed-out copies gone', async () => {
    writeDraftCopy(copy())
    writeDraftCopy(copy({ key: 'k2' }))
    writeDraftCopy(copy({ user: 'sam@example.com' }))
    removeDraftCopy('maya@example.com', 'a1', 'k1')
    localStorage.clear()
    await clearDraftCopies('maya@example.com')
    expect(await afterRestart()).toEqual([])
    expect(listDraftCopies('sam@example.com')).toHaveLength(1)
  })

  it('leaves a copy alone while another tab is writing it', async () => {
    writeDraftCopy(copy())
    localStorage.clear()
    vi.stubGlobal('navigator', {
      locks: { query: async () => ({ held: [{ name: 'suite.mail.draftCopy.v1:k1' }] }) },
    })
    expect(await afterRestart()).toEqual([])
    vi.unstubAllGlobals()
  })
})

describe('draft copies', () => {
  it('keeps people and accounts apart', () => {
    writeDraftCopy(copy())
    writeDraftCopy(copy({ user: 'sam@example.com' }))
    writeDraftCopy(copy({ key: 'k2', account: 'a2' }))
    expect(listDraftCopies('maya@example.com').map((c) => c.key)).toHaveLength(2)
    expect(listDraftCopies('sam@example.com')).toHaveLength(1)

    removeDraftCopy('maya@example.com', 'a1', 'k1')
    expect(listDraftCopies('maya@example.com').map((c) => c.key)).toEqual(['k2'])
    expect(listDraftCopies('sam@example.com')).toHaveLength(1)
  })

  it('does not treat a user whose name starts with another as that one', () => {
    writeDraftCopy(copy({ user: 'maya@example.com.au' }))
    expect(listDraftCopies('maya@example.com')).toEqual([])
  })

  it('lists newest first', () => {
    writeDraftCopy(copy({ key: 'old', savedAt: 1000 + Date.now() - 5000 }))
    writeDraftCopy(copy({ key: 'new' }))
    expect(listDraftCopies('maya@example.com').map((c) => c.key)).toEqual(['new', 'old'])
  })

  it("keeps the user's own copies however old, and lets other people's go", () => {
    const now = Date.now()
    writeDraftCopy(copy({ savedAt: now - DRAFT_COPY_MAX_AGE_MS - 1 }))
    writeDraftCopy(copy({ key: 'fresh', user: 's', savedAt: now - DRAFT_COPY_MAX_AGE_MS + 1000 }))
    writeDraftCopy(copy({ key: 'theirs', user: 's', savedAt: now - DRAFT_COPY_MAX_AGE_MS - 1 }))

    expect(listDraftCopies('maya@example.com', now).map((c) => c.key)).toEqual(['k1'])
    expect(listDraftCopies('s', now).map((c) => c.key)).toEqual(['fresh'])
  })

  it('discards what it cannot read', () => {
    localStorage.setItem('suite.mail.draftCopy.v1:maya%40example.com:a1:bad', '{not json')
    expect(listDraftCopies('maya@example.com')).toEqual([])
    expect(localStorage.length).toBe(0)
  })

  it('clears only the person signing out', () => {
    writeDraftCopy(copy())
    writeDraftCopy(copy({ key: 'k2', account: 'a2' }))
    writeDraftCopy(copy({ user: 'sam@example.com' }))
    clearDraftCopies('maya@example.com')
    expect(listDraftCopies('maya@example.com')).toEqual([])
    expect(listDraftCopies('sam@example.com')).toHaveLength(1)
  })

  it('reports failure rather than throwing when storage is full', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError')
    })
    expect(writeDraftCopy(copy())).toBe(false)
  })

  it('does not throw anywhere when storage is blocked outright', () => {
    const blocked = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError')
    })
    expect(writeDraftCopy(copy())).toBe(false)
    expect(listDraftCopies('maya@example.com')).toEqual([])
    expect(() => removeDraftCopy('maya@example.com', 'a1', 'k1')).not.toThrow()
    expect(() => clearDraftCopies('maya@example.com')).not.toThrow()
    blocked.mockRestore()
  })

  it('reads which copies live composers hold, and none without Web Locks', async () => {
    vi.stubGlobal('navigator', {
      locks: {
        query: async () => ({
          held: [{ name: 'suite.mail.draftCopy.v1:k1' }, { name: 'something-else' }],
        }),
      },
    })
    expect(await heldDraftCopyKeys()).toEqual(new Set(['k1']))
    vi.stubGlobal('navigator', {})
    expect(await heldDraftCopyKeys()).toEqual(new Set())
    vi.unstubAllGlobals()
  })
})
