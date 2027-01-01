import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref, type EffectScope } from 'vue'

import {
  leaveSavingDraft,
  noteDraftOpen,
  setAsideDraftCopies,
} from '@/apps/mail/composables/useDraftRecovery'
import { listDraftCopies, writeDraftCopy, type DraftCopy } from '@/apps/mail/utils/draftCopies'

import { useUnsavedDrafts } from './useUnsavedDrafts'

const requestCompose = vi.hoisted(() => vi.fn())
const raiseToast = vi.hoisted(() => vi.fn())
const discarding = vi.hoisted(() => new Set<string>())
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/apps/mail/utils', () => ({ raiseToast }))
vi.mock('@/apps/mail/utils/composables', () => ({
  useComposeMail: () => ({ composeRequest: { value: undefined }, requestCompose }),
  useDiscardingDrafts: () => ({ isHeld: (id: string) => discarding.has(id) }),
}))
vi.mock('@/api', () => ({ api: {}, client: {} }))
vi.stubGlobal('__', (text: string) => text)

const USER = 'maya@example.com'
const copy = (over: Partial<DraftCopy> = {}): DraftCopy => ({
  key: 'k1',
  user: USER,
  account: 'a1',
  ids: [],
  savedAt: Date.now(),
  uploading: [],
  mail: { subject: 'Hello', html_body: '<p>Hi</p>' },
  ...over,
})

const rows = ref<{ account?: string; draft_ids: string[] }[]>([])
let scope: EffectScope
const show = () =>
  scope.run(() =>
    useUnsavedDrafts({ user: () => USER, accounts: () => ['a1'], rows: () => rows.value }),
  )!
const settled = () => new Promise((resolve) => setTimeout(resolve))
const keysOf = (copies: DraftCopy[]) => copies.map(({ key }) => key)

beforeEach(() => {
  localStorage.clear()
  discarding.clear()
  rows.value = []
  scope = effectScope()
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
  vi.stubGlobal('__', (text: string) => text)
})

describe('drafts kept on this device', () => {
  it('are listed for the account shown, but not while a composer has them open', async () => {
    const drafts = show()
    writeDraftCopy(copy())
    writeDraftCopy(copy({ key: 'k2', account: 'a2' }))
    await settled()
    expect(keysOf(drafts.unlisted.value)).toEqual(['k1'])

    const close = noteDraftOpen(() => 'k1')
    expect(drafts.unlisted.value).toEqual([])
    close()
    expect(keysOf(drafts.unlisted.value)).toEqual(['k1'])
  })

  it('leave out one another tab is still working on', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      locks: { query: async () => ({ held: [{ name: 'suite.mail.draftCopy.v1:k1' }] }) },
    })
    const drafts = show()
    writeDraftCopy(copy())
    writeDraftCopy(copy({ key: 'k2' }))
    await settled()
    expect(keysOf(drafts.unlisted.value)).toEqual(['k2'])
  })

  it("mark the row of an older saved version, only in the draft's own account", async () => {
    const drafts = show()
    writeDraftCopy(copy({ ids: ['d2', 'd1'] }))
    await settled()
    rows.value = [{ account: 'a2', draft_ids: ['d1'] }]
    expect(drafts.unsavedIn(rows.value[0])).toBeUndefined()
    expect(keysOf(drafts.unlisted.value)).toEqual(['k1'])

    rows.value = [{ account: 'a1', draft_ids: ['d1'] }]
    expect(drafts.unsavedIn(rows.value[0])?.key).toBe('k1')
    expect(drafts.unlisted.value).toEqual([])
  })

  it('go with the saved version when that is discarded from the list', async () => {
    const drafts = show()
    writeDraftCopy(copy({ ids: ['d1'] }))
    const stop = vi.fn()
    leaveSavingDraft('k1', stop)
    await settled()

    discarding.add('d1')
    const drop = setAsideDraftCopies('a1', ['d1'])
    expect(stop).toHaveBeenCalledOnce()
    rows.value = []
    expect(drafts.unlisted.value).toEqual([])
    expect(listDraftCopies(USER)).toHaveLength(1)
    drop()
    expect(listDraftCopies(USER)).toEqual([])
  })

  it('stop being retried when discarded, and come back with Undo', async () => {
    const drafts = show()
    writeDraftCopy(copy())
    const stop = vi.fn()
    leaveSavingDraft('k1', stop)
    await settled()

    drafts.discard(drafts.unlisted.value[0])
    await settled()
    expect(stop).toHaveBeenCalledOnce()
    expect(drafts.unlisted.value).toEqual([])

    raiseToast.mock.calls[0][2].onClick()
    await settled()
    expect(keysOf(drafts.unlisted.value)).toEqual(['k1'])
  })
})
