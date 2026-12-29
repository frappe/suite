import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, reactive, ref } from 'vue'

import type { Thread } from '@/apps/mail/types'
import { createApiClient } from '@/platform/server-state'
import { createTransport } from '@/platform/transport'

import { deleteForeverOptions, useThreadActions } from './useThreadActions'

const mocks = vi.hoisted(() => ({
  useMutation: vi.fn<typeof import('@/api').useMutation>(),
  mutation: vi.fn(),
  holdDraft: vi.fn(),
  setUndoAction: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}))
vi.mock('frappe-ui', async (original) => ({
  ...(await original<typeof import('frappe-ui')>()),
  toast: mocks.toast,
}))
vi.mock('@/api', async (original) => ({
  ...(await original<typeof import('@/api')>()),
  useMutation: mocks.useMutation,
  client: { mutation: mocks.mutation },
}))
vi.mock('@/apps/mail/composables/useComposeWindow', () => ({ closeComposeWindowFor: vi.fn() }))
vi.mock('@/apps/mail/utils', async (original) => ({
  ...(await original<typeof import('@/apps/mail/utils')>()),
  getIcon: vi.fn(),
  raisePromiseToast: vi.fn(),
  commitAfterUndo: vi.fn(),
}))
vi.mock('@/apps/mail/utils/composables', () => ({
  useUndo: () => ({ setUndoAction: mocks.setUndoAction, undo: vi.fn() }),
  useDiscardingDrafts: () => ({ holdDraft: mocks.holdDraft, releaseDraft: vi.fn() }),
}))
vi.mock('@/apps/mail/stores/user', () => ({ userStore: () => store }))

const store = reactive({
  accountId: 'account-a',
  mailboxes: { data: [], refetch: vi.fn(() => Promise.resolve()) },
  mailboxIds: {
    inbox: 'inbox',
    sent: 'sent',
    drafts: 'drafts',
    junk: 'junk',
    trash: 'trash',
    snoozed: '',
  },
})
const viewed = fromPartial<Parameters<typeof useThreadActions>[0]['scope']>({
  accountId: computed(() => store.accountId),
  mailboxes: computed(() => store.mailboxes),
  mailboxIds: computed(() => store.mailboxIds),
})
const fetcher = vi.fn<typeof fetch>()
const feedback = vi.fn()
let engine: ReturnType<typeof createApiClient>
let scope: ReturnType<typeof effectScope>

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('__', (message: string, args?: (string | number)[]) =>
    args ? message.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)])) : message,
  )
  store.accountId = 'account-a'
  scope = effectScope()
  engine = createApiClient(
    { mail: () => import('@/apps/mail/client/policy').then((module) => module.registration) },
    { transport: createTransport({ fetch: fetcher, maxRetries: 0 }), feedback },
  )
  mocks.useMutation.mockImplementation(engine.useMutation)
  mocks.mutation.mockImplementation(engine.client.mutation)
})
afterEach(() => {
  scope.stop()
  engine.dispose()
  vi.unstubAllGlobals()
})

it('stars reading-pane messages in the current account and permits retry after refusal', async () => {
  const actions = scope.run(() =>
    useThreadActions({
      scope: viewed,
      rows: computed(() => []),
      mailbox: computed(() => 'inbox'),
      threadID: computed(() => 'thread'),
      selections: ref([]),
      mailThreadRef: ref(null),
      resetThreads: vi.fn(),
      syncAfterAction: vi.fn(),
      removeThreadsFromList: () => [],
      restoreThreadsToList: vi.fn(),
      refillIfEmpty: vi.fn(),
      goToMailbox: vi.fn(),
      goToNextThreadOrMailbox: vi.fn(),
    }),
  )!
  fetcher.mockResolvedValueOnce(
    new Response(
      JSON.stringify({ errors: [{ type: 'PermissionError', message: 'Access refused' }] }),
      { status: 403 },
    ),
  )
  await expect(actions.setFlaggedSubmit({ ids: ['message'], flagged: true })).rejects.toMatchObject(
    {
      status: 403,
    },
  )
  expect(feedback).toHaveBeenCalledOnce()
  expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
    account: 'account-a',
    ids: ['message'],
    flagged: true,
  })

  store.accountId = 'account-b'
  fetcher.mockResolvedValueOnce(
    new Response(JSON.stringify({ message: { ids: ['message'], flagged: false } })),
  )
  await expect(
    actions.setFlaggedSubmit({ ids: ['message'], flagged: false }),
  ).resolves.toBeUndefined()
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(String(fetcher.mock.calls[1][0])).toContain('/suite.mail.api.mail.set_flagged')
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({
    account: 'account-b',
    ids: ['message'],
    flagged: false,
  })
  expect(feedback).toHaveBeenCalledOnce()
})

it('undoes an unsnooze by its token, which has the conversation wait again for its time', async () => {
  const snoozed = { thread_id: 't1', draft_ids: [] }
  const restoreThreadsToList = vi.fn()
  store.mailboxIds.snoozed = 'snoozed'
  const actions = scope.run(() =>
    useThreadActions({
      scope: viewed,
      rows: computed(() => [fromPartial<Thread>(snoozed)]),
      mailbox: computed(() => 'snoozed'),
      threadID: computed(() => undefined),
      selections: ref([]),
      mailThreadRef: ref(null),
      resetThreads: vi.fn(),
      syncAfterAction: vi.fn(),
      removeThreadsFromList: () => [fromPartial<Thread>(snoozed)],
      restoreThreadsToList,
      refillIfEmpty: vi.fn(),
      goToMailbox: vi.fn(),
      goToNextThreadOrMailbox: vi.fn(),
    }),
  )!
  mocks.mutation.mockResolvedValueOnce({ ids: ['m1'], undo: 'token', left_inbox: false })
  mocks.mutation.mockResolvedValue(['m1'])

  await actions.unsnoozeThreads(['t1'])
  expect(mocks.mutation.mock.calls[0][1]).toMatchObject({
    account: 'account-a',
    view: 'snoozed',
    thread_ids: ['t1'],
    action: 'unsnooze',
  })
  const undo = mocks.setUndoAction.mock.calls.findLast(([action]) => action)![0]
  undo()
  await vi.waitFor(() => expect(mocks.mutation).toHaveBeenCalledTimes(2))

  expect(mocks.mutation.mock.calls[1][1]).toEqual({ token: 'token' })
  expect(restoreThreadsToList).toHaveBeenCalledOnce()
})

it('discarding a reply draft from the list holds only the draft, not the mail it answers', () => {
  const conversation = { thread_id: 't1', draft_ids: ['reply'], message_count: 2 }
  const actions = scope.run(() =>
    useThreadActions({
      scope: viewed,
      rows: computed(() =>
        fromPartial<Parameters<typeof useThreadActions>[0]['rows']['value']>([conversation]),
      ),
      mailbox: computed(() => 'drafts'),
      threadID: computed(() => undefined),
      selections: ref([]),
      mailThreadRef: ref(null),
      resetThreads: vi.fn(),
      syncAfterAction: vi.fn(),
      removeThreadsFromList: () => fromPartial([conversation]),
      restoreThreadsToList: vi.fn(),
      refillIfEmpty: vi.fn(),
      goToMailbox: vi.fn(),
      goToNextThreadOrMailbox: vi.fn(),
    }),
  )!

  actions.junkOrDeleteThreads(['t1'], false)

  expect(mocks.holdDraft.mock.calls.map(([id]) => id)).toEqual(['reply'])
})

const archiveFrom = (mailbox: string, restoreThreadsToList = vi.fn()) => {
  const conversation = {
    id: 'm1',
    thread_id: 't1',
    draft_ids: [],
    mailboxes: [{ mailbox_id: mailbox }],
  }
  return scope.run(() =>
    useThreadActions({
      scope: viewed,
      rows: computed(() => [fromPartial<Thread>(conversation)]),
      mailbox: computed(() => mailbox),
      threadID: computed(() => undefined),
      selections: ref([]),
      mailThreadRef: ref(null),
      resetThreads: vi.fn(),
      syncAfterAction: vi.fn(),
      removeThreadsFromList: () => [fromPartial<Thread>(conversation)],
      restoreThreadsToList,
      refillIfEmpty: vi.fn(),
      goToMailbox: vi.fn(),
      goToNextThreadOrMailbox: vi.fn(),
    }),
  )!
}

const acted = (left_inbox: boolean) => ({ ids: ['m1'], undo: 'token', left_inbox })

it('says an archive out of the Inbox on the click, before the server answers', () => {
  mocks.mutation.mockReturnValue(new Promise(() => {}))
  archiveFrom('inbox').handleArchiveThreads(['t1'])

  expect(mocks.toast.success).toHaveBeenCalledWith('Conversation archived', {
    action: { label: 'Undo', onClick: expect.any(Function) },
  })
})

it('waits for the answer to say an archive from a list the row stays on', async () => {
  let land: ((answer: unknown) => void) | undefined
  mocks.mutation.mockReturnValue(
    new Promise((resolve) => {
      land = resolve
    }),
  )
  archiveFrom('a-folder').handleArchiveThreads(['t1'])
  expect(mocks.toast.success).not.toHaveBeenCalled()

  await vi.waitFor(() => expect(land).toBeDefined())
  land?.(acted(false))
  await vi.waitFor(() =>
    expect(mocks.toast.success).toHaveBeenCalledWith('Added to Archive', expect.anything()),
  )
})

it('puts an archived row back on Undo at once, takes the archive back once it lands, and sends the next action after, even once the mailbox closes', async () => {
  const answer = (message: unknown) => new Response(JSON.stringify({ message }))
  const archived = { ...acted(true), running: false }
  let land: ((response: Response) => void) | undefined
  fetcher.mockReturnValueOnce(
    new Promise((resolve) => {
      land = resolve
    }),
  )
  fetcher.mockImplementation(async (url) =>
    answer(String(url).includes('undo_conversation_action') ? ['m1'] : archived),
  )
  const restoreThreadsToList = vi.fn()
  const actions = archiveFrom('inbox', restoreThreadsToList)
  actions.handleArchiveThreads(['t1'])
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce())

  mocks.setUndoAction.mock.calls.findLast(([action]) => action)![0]()
  expect(restoreThreadsToList).toHaveBeenCalledOnce()
  expect(restoreThreadsToList.mock.calls[0][0]).toMatchObject([{ thread_id: 't1' }])
  expect(restoreThreadsToList.mock.calls[0][1]).toBeInstanceOf(Promise)
  actions.handleArchiveThreads(['t1'])
  scope.stop()
  await new Promise((resolve) => setTimeout(resolve))
  expect(fetcher).toHaveBeenCalledOnce()

  land?.(answer(archived))
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3))
  expect(JSON.parse(String(fetcher.mock.calls[1][1]?.body))).toEqual({ token: 'token' })
  expect(JSON.parse(String(fetcher.mock.calls[2][1]?.body))).toMatchObject({
    thread_ids: ['t1'],
    action: 'archive',
  })
  expect(restoreThreadsToList).toHaveBeenCalledOnce()
})

it('moves a conversation whose row has already left the list', async () => {
  const conversation = fromPartial<Thread>({
    id: 'm1',
    thread_id: 't1',
    draft_ids: [],
    mailboxes: [],
  })
  const rows = ref([conversation])
  mocks.mutation.mockResolvedValue(acted(true))
  const actions = scope.run(() =>
    useThreadActions({
      scope: viewed,
      rows: computed(() => rows.value),
      mailbox: computed(() => 'inbox'),
      threadID: computed(() => undefined),
      selections: ref([]),
      mailThreadRef: ref(null),
      resetThreads: vi.fn(),
      syncAfterAction: vi.fn(),
      removeThreadsFromList: () => {
        rows.value = []
        return [conversation]
      },
      restoreThreadsToList: vi.fn(),
      refillIfEmpty: vi.fn(),
      goToMailbox: vi.fn(),
      goToNextThreadOrMailbox: vi.fn(),
    }),
  )!

  actions.handleMoveThreads({ trash: ['t1'] })
  await vi.waitFor(() => expect(mocks.mutation).toHaveBeenCalled())
  expect(mocks.mutation.mock.calls[0][1]).toMatchObject({
    thread_ids: ['t1'],
    action: 'move',
    mailbox: 'trash',
  })
})

describe('the confirmation for deleting conversations forever', () => {
  it('names how many, says it is for good, and its button says what it does', () => {
    const confirm = vi.fn()
    const options = deleteForeverOptions(3, confirm)

    expect(options.title).toBe('Delete 3 conversations forever?')
    expect(options.message).toContain('can’t be undone')
    expect(options.actions.map((action) => action.label)).toEqual(['Cancel', 'Delete forever'])
    const remove = options.actions[1]
    expect(remove).toMatchObject({ theme: 'red' })

    remove.onClick?.()
    expect(confirm).toHaveBeenCalledOnce()
  })

  it('speaks of one conversation as one', () => {
    expect(deleteForeverOptions(1, () => {}).title).toBe('Delete this conversation forever?')
  })
})

it('acts on the message a search found, not on the newer mail of its conversation', async () => {
  const row = fromPartial<Thread>({
    id: 'newer',
    seen: 0,
    thread_id: 't1',
    match_id: 'match',
    draft_ids: [],
    match_copies: [{ id: 'match' }, { id: 'match-sent' }],
  })
  mocks.mutation.mockResolvedValue({
    ids: ['match', 'match-sent'],
    undo: 'token',
    left_inbox: false,
  })
  const actions = scope.run(() =>
    useThreadActions({
      scope: viewed,
      rows: computed(() => [row]),
      mailbox: computed(() => 'search'),
      threadID: computed(() => undefined),
      selections: ref([]),
      mailThreadRef: ref(null),
      resetThreads: vi.fn(),
      syncAfterAction: vi.fn(),
      removeThreadsFromList: () => [row],
      restoreThreadsToList: vi.fn(),
      refillIfEmpty: vi.fn(),
      goToMailbox: vi.fn(),
      goToNextThreadOrMailbox: vi.fn(),
    }),
  )!

  actions.handleSetSeen({ 1: ['t1'] }, true)
  await vi.waitFor(() => expect(mocks.mutation).toHaveBeenCalled())

  expect(mocks.mutation.mock.calls[0][1]).toMatchObject({
    view: 'search',
    action: 'read',
    ids: ['match', 'match-sent'],
  })
})
