import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, ref } from 'vue'

import { flushDraftSavers, stopDraftSavers } from '@/apps/mail/composables/draftSaver'
import { recoverDraftCopies } from '@/apps/mail/composables/useDraftRecovery'
import type { Attachment, ComposeMailData } from '@/apps/mail/types'
import { TransportError } from '@/platform/transport'

import { useComposeMail } from './useComposeMail'

const server = vi.hoisted(() => ({
  updateDraft: vi.fn(),
  create: vi.fn(),
  deleteDraft: vi.fn(),
  cancel: vi.fn(),
}))
const requestCompose = vi.hoisted(() => vi.fn())
type UnsavedToast = { action: { onClick: () => void } }
const toastError = vi.hoisted(() =>
  vi.fn<(message: string, options: UnsavedToast) => string>(() => 'toast-id'),
)
const toastDismiss = vi.hoisted(() => vi.fn())
const toastWarning = vi.hoisted(() => vi.fn())
const raiseToast = vi.hoisted(() => vi.fn())
const commitAfterUndo = vi.hoisted(() => vi.fn())

const scopeAccount = ref('account')
vi.stubGlobal('__', (text: string, args: string[] = []) =>
  args.reduce((result, arg, index) => result.replace(`{${index}}`, arg), text),
)

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(), currentRoute: { value: { fullPath: '/' } } }),
  useRoute: () => ({ params: {} }),
}))
vi.mock('frappe-ui', () => ({
  toast: { error: toastError, success: vi.fn(), warning: toastWarning, dismiss: toastDismiss },
}))
vi.mock('frappe-ui/editor', async (importOriginal) => ({
  ...(await importOriginal<typeof import('frappe-ui/editor')>()),
  Mention: { extend: () => ({ configure: () => ({}) }) },
}))
vi.mock('@/apps/mail/utils/mentionSuggestion', () => ({ createMentionSuggestion: () => ({}) }))
vi.mock('@/apps/mail/resources', () => ({ getAttachmentUrl: vi.fn() }))
vi.mock('@/api', () => ({
  api: {
    mail: {
      messages: { create: 'create', updateDraft: 'updateDraft', deleteDraft: 'deleteDraft' },
      scheduled: { cancel: 'cancel' },
    },
  },
  client: {
    mutation: (reference: 'create' | 'updateDraft' | 'cancel', input: unknown, options: unknown) =>
      server[reference](input, options),
  },
  useMutation: vi.fn(() => ({ run: vi.fn(), isPending: false })),
}))
vi.mock('@/apps/drive', () => ({ useDriveDialogs: () => ({ pickFiles: vi.fn() }) }))
vi.mock('@/apps/mail/utils/inlineImages', () => ({
  processInlineImages: (mail: ComposeMailData) => ({
    html_body: mail.html_body,
    attachments: mail.attachments,
  }),
}))
vi.mock('@/apps/mail/utils', () => ({
  commitAfterUndo,
  raiseError: vi.fn(),
  raiseToast,
}))
interface TestIdentity {
  email: string
  _name: string
  html_signature?: string
}
const mayaIdentities: TestIdentity[] = [{ email: 'maya@example.com', _name: 'Maya' }]
const scope = vi.hoisted<{
  identities?: TestIdentity[]
  load: (identities: TestIdentity[]) => void
}>(() => ({ load: () => {} }))
vi.mock('@/apps/mail/utils/accountScope', () => ({
  injectAccountScope: () => {
    const identities = ref<{ data?: TestIdentity[] }>({ data: scope.identities })
    scope.load = (data) => (identities.value = { data })
    return {
      accountId: scopeAccount,
      account: ref({ default_outgoing_email: 'maya@example.com' }),
      identities,
      mailboxIds: ref({}),
      mailboxes: ref({}),
    }
  },
}))
vi.mock('@/apps/mail/utils/composables', () => ({
  useComposeMail: () => ({ requestCompose, composeRequest: ref() }),
  useDiscardingDrafts: () => ({ holdDraft: vi.fn(), releaseDraft: vi.fn(), restoreDraft: vi.fn() }),
  useListReload: () => ({ requestListReload: vi.fn() }),
  useUndo: () => ({ setUndoAction: vi.fn(), retireUndoAction: vi.fn() }),
}))

const uploaded = (file_url: string): Attachment => ({
  filename: 'brief.pdf',
  blob_id: '',
  type: 'application/pdf',
  size: 1,
  file_url,
  disposition: 'attachment',
})

const draft: ComposeMailData = {
  id: 'draft-1',
  to: [{ email: 'dana@brightwave.example' }],
  subject: 'Fwd: Brief',
  html_body: '<p>See the brief.</p>',
  attachments: [],
}

const saved = (id: string) => ({ id, status: 'Drafted', error: null })
const sent = { id: 'sent-1', status: 'Submitted', error: null }
const networkDown = () => new TransportError({ type: 'NetworkError', message: 'down', status: 0 })
const serverDown = () => new TransportError({ type: 'ServerError', message: 'boom', status: 502 })
const noSuchDraft = () =>
  new TransportError({ type: 'DoesNotExistError', message: 'Not found', status: 404 })
const deferred = <T = unknown>() => {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)))
  return { promise, resolve, reject }
}
const COPY_PREFIX = 'suite.mail.draftCopy.v1'
const copies = () =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith(COPY_PREFIX))
    .map((key) => JSON.parse(localStorage.getItem(key)!))

let open = true
const apps: ReturnType<typeof createApp>[] = []
function compose(
  mailDetails: ComposeMailData | undefined = draft,
  options: Partial<Parameters<typeof useComposeMail>[0]> = {},
  user = 'maya@example.com',
) {
  let composer!: ReturnType<typeof useComposeMail>
  const app = createApp(
    defineComponent({
      setup() {
        composer = useComposeMail({
          mailDetails: structuredClone(mailDetails),
          reloadMails: vi.fn(),
          close: () => (open = false),
          isOpen: () => open,
          host: () => null,
          root: () => null,
          uploadInlineImage: vi.fn(),
          ...options,
        })
        composer.onOpened()
        return () => null
      },
    }),
  )
  app.provide('$user', { data: { name: user, undo_send_period: 10 } })
  app.mount(document.createElement('div'))
  apps.push(app)
  return composer
}

beforeEach(() => {
  open = true
  scopeAccount.value = 'account'
  scope.identities = mayaIdentities
  localStorage.clear()
  server.updateDraft.mockReset()
  server.create.mockReset()
  requestCompose.mockReset()
  toastError.mockClear()
  toastDismiss.mockClear()
  raiseToast.mockClear()
  toastWarning.mockClear()
  commitAfterUndo.mockClear()
  vi.useFakeTimers()
})
afterEach(() => {
  stopDraftSavers()
  for (const app of apps.splice(0)) app.unmount()
  vi.useRealTimers()
})

const tick = () => vi.advanceTimersByTimeAsync(0)
const autosave = () => vi.advanceTimersByTimeAsync(2000)
const unload = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

describe('saving a draft', () => {
  it('shows a refused save until a retry lands', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValueOnce(new Error('Attachment is not a site file'))
    toastError.mockReturnValueOnce('refusal')
    composer.mail.html_body = '<p>See the brief. Edited.</p>'
    await autosave()
    expect(composer.saveState.value.status).toBe('failed')
    expect(toastDismiss).not.toHaveBeenCalled()

    server.updateDraft.mockResolvedValueOnce(saved('draft-2'))
    await flushDraftSavers()
    expect(server.updateDraft).toHaveBeenCalledTimes(2)
    expect(composer.saveState.value.status).toBe('saved')
    expect(toastDismiss.mock.calls).toEqual([['refusal']])
  })

  it('knows when a reopened draft was last saved, in its copy here and the window it moves to', async () => {
    const composer = compose({ ...draft, saved_at: '2026-12-29T09:00:00Z' })
    server.updateDraft.mockRejectedValue(serverDown())
    composer.mail.html_body = '<p>See the brief. Edited.</p>'
    await autosave()
    expect(composer.saveState.value.lastSavedAt).toBe('2026-12-29T09:00:00Z')
    expect(copies()[0]).toMatchObject({ lastSavedAt: '2026-12-29T09:00:00Z' })
    expect(composer.handOff().saved_at).toBe('2026-12-29T09:00:00Z')
  })

  it('does not start a second save while one is under way', async () => {
    const composer = compose()
    server.updateDraft.mockReturnValueOnce(deferred().promise)
    composer.mail.html_body = '<p>See the brief. Edited.</p>'
    await autosave()
    composer.mail.html_body = '<p>See the brief. Edited again.</p>'
    await autosave()
    void flushDraftSavers()
    await tick()
    expect(server.updateDraft).toHaveBeenCalledOnce()
  })

  it('takes a save the server answered with an error for unsaved, and sends it again', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValueOnce({ id: 'draft-1', status: 'Failed', error: 'Refused' })
    composer.mail.subject = 'Fwd: Brief v2'
    await autosave()
    expect(composer.saveState.value.status).toBe('failed')

    server.updateDraft.mockResolvedValueOnce(saved('draft-2'))
    await flushDraftSavers()
    expect(server.updateDraft).toHaveBeenCalledTimes(2)
    expect(server.updateDraft.mock.calls[1][0].subject).toBe('Fwd: Brief v2')
    expect(composer.saveState.value.status).toBe('saved')
  })

  it('does not take a failed status without an error for a save', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValueOnce({ id: 'draft-1', status: 'Failed', error: null })
    composer.mail.subject = 'Fwd: Brief v2'
    await autosave()
    expect(composer.saveState.value.status).toBe('failed')
  })

  it('saves text typed while a save was on the wire', async () => {
    const composer = compose()
    const first = deferred()
    server.updateDraft.mockReturnValueOnce(first.promise)
    server.updateDraft.mockResolvedValue(saved('draft-3'))

    composer.mail.html_body = '<p>One</p>'
    await autosave()
    composer.mail.html_body = '<p>One two</p>'
    await nextTick()
    first.resolve(saved('draft-2'))
    await autosave()

    const lastSave = server.updateDraft.mock.calls.at(-1)![0]
    expect(lastSave.html_body).toBe('<p>One two</p>')
    expect(lastSave.id).toBe('draft-2')
    expect(composer.saveState.value.status).toBe('saved')
  })

  it('saves an attachment that finished uploading during a save', async () => {
    const composer = compose()
    const first = deferred()
    server.updateDraft.mockReturnValueOnce(first.promise)
    server.updateDraft.mockResolvedValue(saved('draft-3'))

    composer.mail.html_body = '<p>Edited</p>'
    await autosave()
    composer.mail.attachments.push(uploaded('/private/files/brief.pdf'))
    await nextTick()
    first.resolve(saved('draft-2'))
    await autosave()

    expect(server.updateDraft.mock.calls.at(-1)![0].attachments).toEqual([
      uploaded('/private/files/brief.pdf'),
    ])
  })

  it('sends the same draft key with every write of one composition', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValue(saved('draft-2'))
    composer.mail.subject = 'A'
    await autosave()
    composer.mail.subject = 'B'
    await autosave()
    const [first, second] = server.updateDraft.mock.calls
    expect(first[0].draft_key).toBeTruthy()
    expect(second[0].draft_key).toBe(first[0].draft_key)
  })

  it('stays with the account a saved draft belongs to', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValue(saved('draft-2'))
    scopeAccount.value = 'other-account'
    composer.mail.subject = 'A'
    await autosave()
    expect(server.updateDraft.mock.calls[0][0].account).toBe('account')
  })
})

describe('the local copy', () => {
  it('is not written while saving works', async () => {
    const composer = compose()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    server.updateDraft.mockResolvedValue(saved('draft-2'))
    composer.mail.html_body = '<p>Secret</p>'
    await nextTick()
    await vi.advanceTimersByTimeAsync(2000)
    expect(server.updateDraft).toHaveBeenCalledOnce()
    expect(copies()).toEqual([])
    expect(setItem.mock.calls.filter(([key]) => key.startsWith(COPY_PREFIX))).toEqual([])
    setItem.mockRestore()
  })

  it('is written when saving fails and removed once a save lands', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValueOnce(networkDown())
    composer.mail.html_body = '<p>Words</p>'
    await autosave()

    expect(copies()).toHaveLength(1)
    expect(copies()[0]).toMatchObject({
      user: 'maya@example.com',
      account: 'account',
      ids: ['draft-1'],
      mail: { html_body: '<p>Words</p>', to: draft.to },
    })
    expect(composer.saveState.value.isCopyKept).toBe(true)

    server.updateDraft.mockResolvedValueOnce(saved('draft-2'))
    await flushDraftSavers()
    expect(copies()).toEqual([])
    expect(composer.saveState.value.isCopyKept).toBe(false)
  })

  it('follows edits made while failing', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValue(networkDown())
    composer.mail.html_body = '<p>One</p>'
    await autosave()
    composer.mail.html_body = '<p>One two</p>'
    await nextTick()
    expect(copies()[0].mail.html_body).toBe('<p>One two</p>')
  })

  it('names files still uploading, which it cannot hold', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValue(networkDown())
    void composer.trackUpload('brief.pdf', new Promise(() => {}))
    composer.mail.html_body = '<p>One</p>'
    await autosave()
    expect(copies()[0].uploading).toEqual(['brief.pdf'])
  })

  it('leaves compose working when storage is blocked, and says nothing is kept', async () => {
    const composer = compose()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Blocked', 'SecurityError')
    })
    server.updateDraft.mockRejectedValue(networkDown())
    composer.mail.html_body = '<p>One</p>'
    await autosave()
    expect(composer.saveState.value).toMatchObject({ status: 'failed', isCopyKept: false })
    expect(unload()).toBe(true)

    server.updateDraft.mockResolvedValue(saved('draft-2'))
    await flushDraftSavers()
    expect(composer.saveState.value.status).toBe('saved')
    setItem.mockRestore()
  })

  it('outlives the same draft opened and saved again', async () => {
    const first = compose()
    server.updateDraft.mockRejectedValue(networkDown())
    first.mail.html_body = '<p>Not on the server</p>'
    await autosave()
    stopDraftSavers()
    server.updateDraft.mockRejectedValue(noSuchDraft())
    await recoverDraftCopies({
      user: 'maya@example.com',
      accounts: ['account'],
      openMinimised: () => false,
      onSaved: vi.fn(),
    })
    await vi.waitFor(() => expect(server.updateDraft).toHaveBeenCalledTimes(2))
    await tick()

    const second = compose()
    await tick()
    server.updateDraft.mockReset()
    server.updateDraft.mockResolvedValue(saved('draft-2'))
    second.mail.subject = 'Edited elsewhere'
    await autosave()
    expect(second.saveState.value.status).toBe('saved')
    expect(second.mail.html_body).toBe(draft.html_body)
    expect(copies().map((copy) => copy.mail.html_body)).toEqual(['<p>Not on the server</p>'])
  })
})

describe('sending', () => {
  it('goes out with what is on screen, in one step, ahead of the pending save', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValue(sent)
    composer.mail.html_body = '<p>Last word</p>'
    await composer.sendMail()

    expect(server.updateDraft).toHaveBeenCalledOnce()
    expect(server.updateDraft.mock.calls[0][0]).toMatchObject({
      submit: true,
      html_body: '<p>Last word</p>',
    })
    expect(open).toBe(false)
  })

  it('waits for a save under way, and goes on the id it left', async () => {
    const composer = compose()
    const landing = deferred()
    server.updateDraft.mockReturnValueOnce(landing.promise)
    server.updateDraft.mockResolvedValueOnce(sent)

    composer.mail.html_body = '<p>One</p>'
    await autosave()
    composer.mail.html_body = '<p>One two</p>'
    const sending = composer.sendMail()
    await tick()
    expect(server.updateDraft).toHaveBeenCalledOnce()

    landing.resolve(saved('draft-2'))
    await sending
    expect(server.updateDraft.mock.calls[1][0]).toMatchObject({
      id: 'draft-2',
      submit: true,
      html_body: '<p>One two</p>',
    })
  })

  it('goes out even when the save before it failed, with the text on screen', async () => {
    const composer = compose()
    const landing = deferred()
    server.updateDraft.mockReturnValueOnce(landing.promise)
    server.updateDraft.mockResolvedValueOnce(sent)

    composer.mail.html_body = '<p>One</p>'
    await autosave()
    const sending = composer.sendMail()
    landing.reject(serverDown())
    await sending

    expect(server.updateDraft.mock.calls[1][0]).toMatchObject({
      submit: true,
      html_body: '<p>One</p>',
    })
    expect(open).toBe(false)
  })

  it('stays open and says it may not have gone out when the connection drops, keeping the text safe', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValueOnce(networkDown())
    composer.mail.html_body = '<p>Words</p>'
    await composer.sendMail()

    expect(open).toBe(true)
    expect(toastError).toHaveBeenCalledWith('Message may not have been sent', {
      description: 'The connection dropped. You can safely send it again.',
    })
    expect(raiseToast).not.toHaveBeenCalledWith('Message sent', expect.anything())
    expect(copies()[0].mail.html_body).toBe('<p>Words</p>')
    expect(composer.saveState.value.status).toBe('failed')
  })

  it('says it was not sent when the server answers that it is down', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValueOnce(serverDown())
    await composer.sendMail()

    expect(toastError).toHaveBeenCalledWith('Message not sent', {
      description: 'The server is down. Try again in a moment.',
    })
  })

  it('does not report sent or close on any answer but Submitted', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValueOnce({ id: 'draft-1', status: 'Failed', error: null })
    await composer.sendMail()
    expect(open).toBe(true)
    expect(raiseToast).not.toHaveBeenCalledWith('Message sent', expect.anything())
  })

  it('leaves nothing behind once sent', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValueOnce(networkDown())
    composer.mail.html_body = '<p>Words</p>'
    await autosave()
    expect(copies()).toHaveLength(1)

    server.updateDraft.mockResolvedValueOnce(sent)
    await composer.sendMail()
    expect(copies()).toEqual([])

    server.updateDraft.mockClear()
    await vi.advanceTimersByTimeAsync(120_000)
    await composer.leave()
    expect(server.updateDraft).not.toHaveBeenCalled()
    expect(toastError).not.toHaveBeenCalled()
  })

  it('takes a save answered as sent for sent, and saves no more', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValue(sent)
    composer.mail.html_body = '<p>Still here</p>'
    await autosave()

    expect(open).toBe(false)
    expect(raiseToast).toHaveBeenCalledWith('Message sent', 'success', undefined)
    expect(copies()).toEqual([])
    server.updateDraft.mockClear()
    composer.mail.html_body = '<p>Still here, edited</p>'
    await vi.advanceTimersByTimeAsync(10_000)
    expect(server.updateDraft).not.toHaveBeenCalled()
  })

  it.each([
    ['sent again', (composer: ReturnType<typeof compose>) => composer.sendMail()],
    ['left to save itself', () => autosave()],
  ])(
    'keeps words corrected after a send that did go out as a new draft, when %s',
    async (_, goOn) => {
      const composer = compose()
      server.updateDraft.mockRejectedValueOnce(networkDown())
      await composer.sendMail()
      composer.mail.html_body = '<p>Corrected</p>'
      server.updateDraft.mockResolvedValue({ ...sent, sent_other_words: true })
      server.create.mockResolvedValue(saved('draft-9'))
      await goOn(composer)
      await autosave()

      expect(open).toBe(true)
      expect(toastWarning).toHaveBeenCalledExactlyOnceWith(
        'Message sent without your last changes',
        expect.anything(),
      )
      expect(raiseToast).not.toHaveBeenCalledWith('Message sent', expect.anything())
      expect(server.create).toHaveBeenLastCalledWith(
        expect.objectContaining({ html_body: '<p>Corrected</p>', save_as_draft: true }),
        expect.anything(),
      )
      expect(composer.mail.id).toBe('draft-9')
    },
  )

  it.each([
    ['typed', async () => {}],
    ['typed, then sent,', (composer: ReturnType<typeof compose>) => composer.sendMail()],
  ])('keeps words %s while the answer that it had gone out was on its way', async (_, goOn) => {
    const composer = compose()
    server.updateDraft.mockRejectedValueOnce(networkDown())
    await composer.sendMail()
    const answer = deferred()
    server.updateDraft.mockReturnValueOnce(answer.promise)
    server.updateDraft.mockResolvedValue(saved('draft-10'))
    server.create.mockResolvedValue(saved('draft-9'))
    await autosave()
    composer.mail.html_body = '<p>Typed meanwhile</p>'
    const going = goOn(composer)
    answer.resolve({ ...sent, sent_other_words: false })
    await going
    await autosave()

    expect(open).toBe(true)
    const sends = [...server.create.mock.calls, ...server.updateDraft.mock.calls].filter(
      ([input]) => input.submit || input.save_as_draft === false,
    )
    expect(sends).toHaveLength(1)
    expect(server.create.mock.calls[0][0].html_body).toBe('<p>Typed meanwhile</p>')
  })

  it('says a send that was scheduled is scheduled, though plain Send found it', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValueOnce(networkDown())
    await composer.sendMail('2027-01-05T09:00:00Z').catch(() => {})
    server.updateDraft.mockResolvedValue({
      ...sent,
      submission_id: 'submission-1',
      send_at: '2027-01-05T09:00:00Z',
      undo_send_period: null,
      sent_other_words: false,
    })
    await composer.sendMail()
    expect(raiseToast).toHaveBeenCalledWith('Send scheduled', 'success', expect.anything())
  })

  it.each([
    ['still held back, offers Undo for what is left of it', 6, 'Undo', 6000],
    ['long gone, offers none', -60, undefined, undefined],
  ])('finds a send whose answer was lost: %s', async (_, secondsLeft, label, ms) => {
    const composer = compose()
    server.updateDraft.mockRejectedValueOnce(networkDown())
    await composer.sendMail()
    server.updateDraft.mockResolvedValue({
      ...sent,
      submission_id: 'submission-1',
      send_at: new Date(Date.now() + 2000 + secondsLeft * 1000).toISOString(),
      undo_send_period: 10,
    })
    await autosave()

    expect(open).toBe(false)
    expect(toastDismiss).toHaveBeenCalledWith('toast-id')
    const call = raiseToast.mock.calls.find(([message]) => message === 'Message sent')
    expect(call?.[2]?.label).toBe(label)
    expect(call?.[3]).toBe(ms)
  })

  it('says a mail is unsent though the reply box closed before the answer came', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValue({
      ...sent,
      submission_id: 'submission-1',
      send_at: new Date(Date.now() + 10000).toISOString(),
      undo_send_period: 10,
    })
    await composer.sendMail()
    const answer = deferred()
    server.cancel.mockReturnValueOnce(answer.promise)
    raiseToast.mock.calls[0][2].onClick()
    for (const app of apps.splice(0)) app.unmount()
    answer.resolve({})
    await tick()

    expect(raiseToast).toHaveBeenLastCalledWith('Message unsent. It is back in your drafts.')
  })

  it('does not send a draft that was sent, discarded or saved over elsewhere', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValueOnce(noSuchDraft())
    await composer.sendMail()
    expect(open).toBe(true)
    expect(composer.saveState.value.status).toBe('gone')

    server.updateDraft.mockClear()
    server.create.mockClear()
    await composer.sendMail()
    expect(server.updateDraft).not.toHaveBeenCalled()
    expect(server.create).not.toHaveBeenCalled()
  })
})

describe('a draft gone from the server', () => {
  const goneComposer = async (details: ComposeMailData = draft) => {
    const composer = compose(details)
    server.updateDraft.mockRejectedValueOnce(noSuchDraft())
    composer.mail.html_body = '<p>Mine</p>'
    await autosave()
    return composer
  }

  it('keeps the text and stops writing', async () => {
    const composer = await goneComposer()
    expect(composer.saveState.value.status).toBe('gone')
    expect(composer.mail.html_body).toBe('<p>Mine</p>')
    expect(copies()[0].mail.html_body).toBe('<p>Mine</p>')
    server.updateDraft.mockClear()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(server.updateDraft).not.toHaveBeenCalled()
  })

  it('becomes a separate new draft when kept, leaving the other alone', async () => {
    const composer = await goneComposer()
    const oldKey = composer.mail.draft_key
    server.create.mockResolvedValueOnce(saved('new-1'))
    await composer.keepAsNewDraft()

    expect(server.create).toHaveBeenCalledOnce()
    const [input] = server.create.mock.calls[0]
    expect(input).toMatchObject({ html_body: '<p>Mine</p>', save_as_draft: true })
    expect(input.draft_key).not.toBe(oldKey)
    expect(composer.mail.id).toBe('new-1')
    expect(composer.saveState.value.status).toBe('saved')
    expect(copies()).toEqual([])
  })

  it('is still a reply when kept as a new draft', async () => {
    const composer = await goneComposer({
      ...draft,
      subject: 'Re: Brief',
      in_reply_to: 'brief@brightwave.example',
      in_reply_to_id: 'brief-1',
    })
    server.create.mockResolvedValueOnce(saved('new-1'))
    await composer.keepAsNewDraft()

    expect(server.create.mock.calls[0][0]).toMatchObject({
      in_reply_to: 'brief@brightwave.example',
      in_reply_to_id: 'brief-1',
    })
  })

  it('has nothing on the server to remove when discarded', async () => {
    const composer = await goneComposer()
    await composer.discardMail()
    expect(commitAfterUndo.mock.calls[0][0].removal).toEqual({ kind: 'messages', names: [] })
    expect(copies()).toEqual([])
  })
})

describe('leaving', () => {
  it('saves on the way out', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValue(saved('draft-2'))
    composer.mail.html_body = '<p>Last words.</p>'
    open = false
    await composer.leave()
    expect(server.updateDraft.mock.calls[0][0].html_body).toBe('<p>Last words.</p>')
    expect(toastError).not.toHaveBeenCalled()
  })

  it('leaves a refused draft to its row in Drafts, without another message', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValue(new Error('Attachment is not a site file'))
    toastError.mockReturnValueOnce('refusal')
    composer.mail.html_body = '<p>Last words.</p>'
    await autosave()
    open = false
    await composer.leave()
    expect(copies()).toHaveLength(1)
    expect(toastError).toHaveBeenCalledOnce()
    expect(toastDismiss.mock.calls).toEqual([['refusal']])
  })

  it('offers to reopen a refused draft the browser could not keep', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValue(new Error('Attachment is not a site file'))
    toastError.mockReturnValueOnce('refusal').mockReturnValueOnce('reopen')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    composer.mail.html_body = '<p>Last words.</p>'
    await autosave()
    expect(toastDismiss).not.toHaveBeenCalled()
    open = false
    await composer.leave()
    vi.mocked(Storage.prototype.setItem).mockRestore()

    expect(toastDismiss.mock.calls).toEqual([['refusal']])
    const [message, options] = toastError.mock.calls[1]
    expect(message).toBe('Draft not saved')
    expect(options.description).toBe('Attachment is not a site file')
    options.action.onClick()
    expect(requestCompose).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'draft-1',
        html_body: '<p>Last words.</p>',
        account: 'account',
        restored: true,
      }),
    )
    server.updateDraft.mockClear()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(server.updateDraft).not.toHaveBeenCalled()
  })

  it('goes on trying off screen without a word, and clears everything when it lands', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValueOnce(networkDown())
    composer.mail.html_body = '<p>Last words.</p>'
    open = false
    await composer.leave()
    expect(copies()).toHaveLength(1)
    expect(toastError).not.toHaveBeenCalled()

    server.updateDraft.mockResolvedValueOnce(saved('draft-2'))
    await vi.advanceTimersByTimeAsync(2000)
    expect(server.updateDraft).toHaveBeenCalledTimes(2)
    expect(copies()).toEqual([])
    expect(raiseToast).toHaveBeenCalledWith('Draft saved')

    server.updateDraft.mockClear()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(server.updateDraft).not.toHaveBeenCalled()
  })

  it('never writes its older words over a composer that opened the kept copy', async () => {
    const closed = compose()
    server.updateDraft.mockRejectedValue(networkDown())
    closed.mail.html_body = '<p>Older</p>'
    open = false
    await closed.leave()
    const [kept] = copies()

    server.updateDraft.mockClear()
    server.updateDraft.mockResolvedValue(saved('draft-2'))
    const reopened = compose({ ...draft, ...kept.mail, draft_key: kept.key, restored: true })
    reopened.mail.html_body = '<p>Newer</p>'
    await vi.advanceTimersByTimeAsync(120_000)
    expect(server.updateDraft.mock.calls.at(-1)?.[0].html_body).toBe('<p>Newer</p>')
    expect(server.updateDraft.mock.calls.map(([input]) => input.html_body)).not.toContain(
      '<p>Older</p>',
    )
  })

  it('waits for a file still uploading, then saves it with the draft', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValue(saved('draft-2'))
    const upload = deferred()
    void composer.trackUpload(
      'brief.pdf',
      upload.promise.then(() => composer.mail.attachments.push(uploaded('/f/b.pdf'))),
    )
    composer.mail.html_body = '<p>See attached</p>'
    open = false
    const leaving = composer.leave()
    await tick()
    expect(server.updateDraft).not.toHaveBeenCalled()

    upload.resolve(undefined)
    await leaving
    expect(server.updateDraft.mock.calls.at(-1)![0].attachments).toEqual([uploaded('/f/b.pdf')])
  })

  it('still saves the file when an earlier save lands while it uploads', async () => {
    const composer = compose()
    const sent: unknown[] = []
    server.updateDraft.mockImplementation(async (input: { attachments: unknown[] }) => {
      sent.push(JSON.parse(JSON.stringify(input.attachments)))
      return saved('draft-2')
    })
    const upload = deferred()
    void composer.trackUpload(
      'brief.pdf',
      upload.promise.then(() => composer.mail.attachments.push(uploaded('/f/b.pdf'))),
    )
    composer.mail.html_body = '<p>See attached</p>'
    await tick()
    open = false
    const leaving = composer.leave()
    await vi.advanceTimersByTimeAsync(2000)
    expect(sent).toEqual([[]])

    upload.resolve(undefined)
    await leaving
    expect(sent.at(-1)).toEqual([uploaded('/f/b.pdf')])
  })

  it('a composition with a file uploading is not an untouched one', async () => {
    const composer = compose({})
    expect(composer.isUntouched.value).toBe(true)
    void composer.trackUpload('brief.pdf', new Promise(() => {}))
    expect(composer.isUntouched.value).toBe(false)
  })

  it('hands unsaved text to the next composer, which saves it on opening', async () => {
    const composer = compose()
    composer.mail.html_body = '<p>Unsaved</p>'
    await nextTick()
    const handed = JSON.parse(JSON.stringify(composer.handOff()))
    expect(handed.restored).toBe(true)
    expect(handed.draft_key).toBe(composer.mail.draft_key)

    server.updateDraft.mockResolvedValue(saved('draft-2'))
    const next = compose(handed)
    await tick()
    expect(server.updateDraft).toHaveBeenCalledOnce()
    expect(server.updateDraft.mock.calls[0][0].draft_key).toBe(handed.draft_key)
    expect(next.saveState.value.status).toBe('saved')
  })

  it('brings a file still uploading along to the next composer', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValue(saved('draft-2'))
    const upload = deferred<void>()
    void composer.trackUpload(
      'brief.pdf',
      upload.promise.then(() =>
        composer.attachFile({ file_name: 'brief.pdf', file_url: '/private/files/brief.pdf' }),
      ),
    )
    const next = compose(composer.handOff())
    expect(next.isUploading.value).toBe(true)
    upload.resolve()
    await autosave()
    expect(next.isUploading.value).toBe(false)
    expect(server.updateDraft.mock.lastCall?.[0].attachments).toMatchObject([
      { filename: 'brief.pdf' },
    ])
  })

  it('hands over saved text without another save', async () => {
    const composer = compose()
    const handed = JSON.parse(JSON.stringify(composer.handOff()))
    expect(handed.restored).toBe(false)
    compose(handed)
    await tick()
    expect(server.updateDraft).not.toHaveBeenCalled()
  })

  it('warns before the page closes while text is only on screen', async () => {
    const composer = compose()
    expect(unload()).toBe(false)

    server.updateDraft.mockResolvedValue(saved('draft-2'))
    composer.mail.html_body = '<p>Words</p>'
    await nextTick()
    expect(unload()).toBe(true)
    await vi.advanceTimersByTimeAsync(2000)
    expect(unload()).toBe(false)
  })

  it('does not warn once a failed save is kept on the device', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValue(networkDown())
    composer.mail.html_body = '<p>Words</p>'
    await autosave()
    expect(unload()).toBe(false)
  })

  it('warns while a file is uploading', async () => {
    const composer = compose()
    void composer.trackUpload('brief.pdf', new Promise(() => {}))
    expect(unload()).toBe(true)
  })

  it('saves as the page is put away, with a request that outlives it', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValue(saved('draft-2'))
    composer.mail.html_body = '<p>Words</p>'
    await nextTick()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    await tick()
    vi.restoreAllMocks()
    expect(server.updateDraft.mock.calls[0][1]).toMatchObject({ keepalive: true })
  })

  it('keeps the words on the device as the page is put away while a save hangs', async () => {
    const composer = compose()
    server.updateDraft.mockImplementation(() => new Promise(() => {}))
    composer.mail.html_body = '<p>One</p>'
    await autosave()
    composer.mail.html_body = '<p>One two</p>'
    await nextTick()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    vi.restoreAllMocks()
    expect(copies().map(({ mail }) => mail.html_body)).toEqual(['<p>One two</p>'])
  })

  it('saves a page put away the ordinary way when the mail is more than such a request can carry', async () => {
    const composer = compose()
    server.updateDraft.mockResolvedValue(saved('draft-2'))
    composer.mail.html_body = `<p>${'€'.repeat(25_000)}</p>`
    await nextTick()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    await tick()
    vi.restoreAllMocks()
    expect(server.updateDraft.mock.calls[0][1]).not.toMatchObject({ keepalive: true })
  })

  it('removes the copy when discarded', async () => {
    const composer = compose()
    server.updateDraft.mockRejectedValue(networkDown())
    composer.mail.html_body = '<p>Words</p>'
    await autosave()
    await composer.discardMail()
    expect(copies()).toEqual([])
  })
})
