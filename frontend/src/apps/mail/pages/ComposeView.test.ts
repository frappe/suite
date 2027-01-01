import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

import { stopDraftSavers } from '@/apps/mail/composables/draftSaver'
import { useThreadReload } from '@/apps/mail/composables/useThreadReload'
import { useListReload } from '@/apps/mail/utils/composables'
import { translate } from '@/platform/translation'

import ComposeView from './ComposeView.vue'

const server = vi.hoisted<{
  asked: string[]
  answer: (method: string) => Promise<Response> | Response
}>(() => ({ asked: [], answer: () => new Response('{}') }))
vi.hoisted(() => {
  globalThis.fetch = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
    const method = url.pathname.split('.').at(-1) ?? ''
    server.asked.push(method)
    return server.answer(method)
  }
})
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('frappe-ui', async () => {
  const { defineComponent } = await import('vue')
  const shut = defineComponent({ setup: () => () => null })
  return {
    ...(await import('../../../../../node_modules/frappe-ui/src/components/Avatar')),
    ...(await import('../../../../../node_modules/frappe-ui/src/components/Button')),
    ...(await import('../../../../../node_modules/frappe-ui/src/components/Combobox')),
    ...(await import('../../../../../node_modules/frappe-ui/src/components/Dropdown')),
    ...(await import('../../../../../node_modules/frappe-ui/src/components/Popover')),
    ...(await import('../../../../../node_modules/frappe-ui/src/components/Tooltip')),
    ...(await import('../../../../../node_modules/frappe-ui/src/composables/usePortalTarget')),
    ...(await import('../../../../../node_modules/frappe-ui/src/utils/useFileUpload')),
    ...(await import('../../../../../node_modules/frappe-ui/src/components/BottomSheet')),
    Dialog: shut,
    ErrorMessage: shut,
    FormControl: shut,
    toast: { ...toasts, dismiss: vi.fn(), warning: vi.fn(), info: vi.fn() },
  }
})
const handoff = vi.hoisted<{ draft?: object; startAt?: 'to'; isPageLoad?: true }>(() => ({}))
vi.mock('@/apps/mail/composables/composeHandoff', () => ({
  takePendingCompose: () => ({ ...handoff }),
}))
vi.hoisted(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
})
vi.mock('@/apps/mail/components/Modals/ScheduleSendModal.vue', async () => {
  const { defineComponent, h: render } = await import('vue')
  return {
    default: defineComponent({
      props: { modelValue: Boolean, save: Function },
      setup: (props) => () =>
        props.modelValue
          ? render('button', { onClick: () => props.save?.('2026-12-01T09:00:00Z') }, 'Monday 9 AM')
          : null,
    }),
  }
})
const pickFiles = vi.hoisted(() => vi.fn())
vi.mock('@/apps/drive', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apps/drive')>()),
  useDriveDialogs: () => ({ pickFiles }),
}))
const upload = vi.hoisted(() => vi.fn())
vi.mock('@/apps/mail/utils/text-editor', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apps/mail/utils/text-editor')>()),
  uploadFunction: upload,
}))
vi.mock('@/apps/mail/router', () => ({ default: {} }))
const identity = vi.hoisted<{ arrive?: (signature?: string) => void }>(() => ({}))
vi.mock('@/apps/mail/utils/accountScope', async () => {
  const { computed, ref } = await import('vue')
  const signature = ref<string>()
  identity.arrive = (html) => (signature.value = html)
  const scope = () => ({
    accountId: computed(() => 'acc'),
    account: computed(() => ({ default_outgoing_email: 'maya@example.com' })),
    identities: computed(() => ({
      data: [{ email: 'maya@example.com', _name: 'Maya', html_signature: signature.value }],
    })),
    mailboxIds: computed(() => ({ sent: 'e' })),
  })
  return { injectAccountScope: scope, provideAccountScope: scope }
})

Element.prototype.scrollIntoView = () => {}
Range.prototype.getClientRects = () => fromPartial<DOMRectList>({ length: 0, item: () => null })
Range.prototype.getBoundingClientRect = () => new DOMRect()

const apps: ReturnType<typeof createApp>[] = []
beforeEach(() => {
  server.asked = []
  server.answer = () => reply({ message: [] })
  pickFiles.mockReset()
  upload.mockReset()
  toasts.error.mockReset()
  toasts.success.mockReset()
  handoff.draft = undefined
  handoff.startAt = undefined
  handoff.isPageLoad = undefined
  localStorage.clear()
  window.history.replaceState(null, '')
  identity.arrive?.(undefined)
})
afterEach(() => {
  stopDraftSavers()
  vi.useRealTimers()
  for (const app of apps.splice(0)) app.unmount()
  document.body.innerHTML = ''
})

async function openComposePage(from: string | null = '/mail') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/mail', component: { render: () => null } },
      {
        path: '/mail/account/:accountId/mailbox/:mailbox/:threadID',
        component: { render: () => null },
      },
      { path: '/mail/compose', component: ComposeView },
    ],
  })
  if (from === null) await router.push('/mail/compose')
  else {
    await router.push(from)
    await router.push({ path: '/mail/compose', state: { back: from } })
  }
  const app = createApp({ render: () => h(RouterView) })
  app.config.globalProperties.__ = translate
  app.provide('$user', { data: { name: 'maya@example.com', undo_send_period: 10 } })
  app.use(router)
  app.mount(document.body.appendChild(document.createElement('div')))
  apps.push(app)
  await vi.waitFor(() => expect(button('Attach')).not.toBeNull())
  return router
}

const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  ) ?? null
const sheetRows = () =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].map((row) =>
    row.textContent?.trim(),
  )
const sheetRow = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find(
    (row) => row.textContent?.trim() === label,
  )
const openSheet = async (trigger: string) => {
  button(trigger)!.click()
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull())
}
const watchFileChooser = () => {
  const clicked: HTMLInputElement[] = []
  const record = (event: Event) => {
    if (event.target instanceof HTMLInputElement && event.target.type === 'file')
      clicked.push(event.target)
  }
  document.addEventListener('click', record, true)
  onTestFinished(() => document.removeEventListener('click', record, true))
  return clicked
}

describe("the compose page's paperclip", () => {
  it('offers a file from the device and one from Drive, and nothing else', async () => {
    await openComposePage()

    await openSheet('Attach')

    expect(sheetRows()).toEqual(['Upload from computer', 'Attach from Drive'])
  })

  it('attaches the file chosen on the device from Upload from computer', async () => {
    upload.mockResolvedValueOnce({
      name: 'file-2',
      file_name: 'Report.pdf',
      file_url: '/private/files/Report.pdf',
      file_size: 1024,
    })
    await openComposePage()
    const chooserOpened = watchFileChooser()

    await openSheet('Attach')
    sheetRow('Upload from computer')!.click()
    await nextTick()

    expect(chooserOpened).toHaveLength(1)
    expect(pickFiles).not.toHaveBeenCalled()

    const chooser = chooserOpened[0]
    const report = new File(['%PDF'], 'Report.pdf', { type: 'application/pdf' })
    Object.defineProperty(chooser, 'files', { value: [report], configurable: true })
    chooser.dispatchEvent(new Event('change'))

    await vi.waitFor(() => expect(document.body.textContent).toContain('Report.pdf'))
    expect(upload).toHaveBeenCalledWith(report)
  })

  it('attaches the files picked in Drive from Attach from Drive', async () => {
    server.answer = (method) =>
      method === 'attach_drive_files'
        ? reply({
            message: [
              {
                name: 'file-1',
                file_name: 'Invoice.pdf',
                file_url: '/private/files/Invoice.pdf',
                file_size: 2048,
              },
            ],
          })
        : reply({ message: [] })
    pickFiles.mockResolvedValueOnce([{ name: 'node-invoice', title: 'Invoice.pdf' }])
    await openComposePage()
    const chooserOpened = watchFileChooser()

    await openSheet('Attach')
    sheetRow('Attach from Drive')!.click()

    await vi.waitFor(() => expect(document.body.textContent).toContain('Invoice.pdf'))
    expect(pickFiles).toHaveBeenCalledOnce()
    expect(server.asked).toContain('attach_drive_files')
    expect(chooserOpened).toHaveLength(0)
  })
})

describe("the compose page's More actions", () => {
  it('leaves Drive to the paperclip', async () => {
    await openComposePage()

    await openSheet('More actions')

    expect(sheetRows()).toContain('Schedule send')
    expect(sheetRows()).not.toContain('Attach from Drive')
  })
})

describe('leaving the compose page', () => {
  const openSigned = async () => {
    await openComposePage()
    identity.arrive!('<p>Maya, Northwind</p>')
    await vi.waitFor(() =>
      expect(document.querySelector('.ProseMirror')?.textContent).toContain('Maya, Northwind'),
    )
  }
  const close = async () => {
    button('Close')!.click()
    await vi.waitFor(() => expect(button('Close')).toBeNull())
    await new Promise((resolve) => setTimeout(resolve))
  }

  it('leaves nothing in Drafts when nothing was written', async () => {
    await openSigned()

    await close()

    expect(server.asked).not.toContain('create_mail')
  })

  it('saves nothing while it stays open with nothing written, so a reload leaves no blank draft', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await openSigned()

    await vi.advanceTimersByTimeAsync(2_500)

    expect(server.asked).not.toContain('create_mail')
  })

  it('has the list it goes back to show the draft it kept, once it is saved', async () => {
    const { listReloadRequest } = useListReload()
    const before = listReloadRequest.value
    server.answer = (method) =>
      method === 'create_mail'
        ? reply({
            message: {
              name: 'draft-1',
              id: 'draft-1',
              status: 'Drafted',
              error: null,
              thread_id: null,
              submission_id: null,
              refused_recipients: [],
              send_at: null,
              undo_send_period: null,
            },
          })
        : reply({ message: [] })
    await openSigned()
    const subject = document.querySelector<HTMLInputElement>('input[aria-label="Subject"]')!
    subject.value = 'Brief'
    subject.dispatchEvent(new Event('input'))

    await close()

    await vi.waitFor(() => expect(listReloadRequest.value).toBeGreaterThan(before))
    expect(server.asked).toContain('create_mail')
  })
})

describe("the compose page's island", () => {
  it('swaps its tools for the formatting, and back', async () => {
    await openComposePage()
    const shown = () => ({ attach: !!button('Attach'), bold: !!button('Bold') })
    expect(shown()).toEqual({ attach: true, bold: false })

    button('Formatting')!.click()
    await nextTick()
    expect(shown()).toEqual({ attach: false, bold: true })

    button('Formatting')!.click()
    await nextTick()
    expect(shown()).toEqual({ attach: true, bold: false })
  })
})

describe('scheduling from the compose page', () => {
  it('sends at the time picked from Schedule send', async () => {
    handoff.draft = {
      id: 'draft-1',
      to: [{ email: 'dana@brightwave.example' }],
      subject: 'Brief',
      html_body: '<p>Looks good.</p>',
      attachments: [],
    }
    server.answer = (method) =>
      method === 'update_draft_mail'
        ? reply({
            message: {
              name: 'draft-1',
              id: 'draft-1',
              status: 'Submitted',
              error: null,
              thread_id: null,
              submission_id: 'submission-1',
              refused_recipients: [],
              send_at: '2026-12-01T09:00:00Z',
              undo_send_period: null,
            },
          })
        : reply({ message: [] })
    await openComposePage()

    await openSheet('More actions')
    sheetRow('Schedule send')!.click()
    await vi.waitFor(() => expect(button('Monday 9 AM')).not.toBeNull())
    button('Monday 9 AM')!.click()

    await vi.waitFor(() =>
      expect(toasts.success.mock.calls.map(([message]) => message)).toContain('Send scheduled'),
    )
  })
})

describe("the compose page's Send, held", () => {
  it('opens the time to send at, and sends nothing', async () => {
    handoff.draft = {
      id: 'draft-1',
      to: [{ email: 'dana@brightwave.example' }],
      subject: 'Brief',
      html_body: '<p>Looks good.</p>',
      attachments: [],
    }
    await openComposePage()
    const send = button('Send')!

    send.dispatchEvent(new Event('pointerdown'))
    await new Promise((resolve) => setTimeout(resolve, 500))
    send.dispatchEvent(new Event('pointerup'))
    send.click()

    await vi.waitFor(() => expect(button('Monday 9 AM')).not.toBeNull())
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(server.asked).not.toContain('update_draft_mail')
  })
})

describe('closing the compose page', () => {
  it('lands in Mail when it was opened at its own address, with no page behind it', async () => {
    const router = await openComposePage(null)

    button('Close')!.click()

    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/mail'))
  })
})

describe("the compose page's reminder", () => {
  it('says when it is set for, opened again, and offers to change or remove it', async () => {
    await openComposePage()
    await openSheet('Remind me if no reply')
    expect(sheetRows()).toContain('Pick a date and time…')
    document.querySelector<HTMLElement>('[role="dialog"] button')!.click()
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull())

    const bell = [...document.querySelectorAll('button')].find((b) =>
      b.getAttribute('aria-label')?.startsWith('Reminder '),
    )!
    bell.click()

    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull())
    const sheet = document.querySelector('[role="dialog"]')!.textContent
    expect(sheet).toMatch(/Reminder set for /)
    expect(sheet).toContain('Change to')
    expect(sheetRows()).toContain('Remove reminder')
  })
})

describe('a draft the compose page cannot save', () => {
  const writeWhileSavesFail = async (status: number, ms = 5_000) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    server.answer = (method) =>
      method === 'update_draft_mail' ? reply({ exc_type: 'X' }, status) : reply({ message: [] })
    handoff.draft = {
      id: 'draft-1',
      to: [{ email: 'dana@brightwave.example' }],
      subject: 'Brief',
      html_body: '<p>Looks good.</p>',
      attachments: [],
    }
    await openComposePage()
    const subject = document.querySelector<HTMLInputElement>('input[aria-label="Subject"]')!
    subject.value = 'Brief, again'
    subject.dispatchEvent(new Event('input'))
    await vi.advanceTimersByTimeAsync(ms)
  }

  it('says so beside the title', async () => {
    await writeWhileSavesFail(502, 35_000)
    expect(document.querySelector('header')?.textContent).toContain('Server down · On this device')
  })

  it('has the text back after a reload of the page, and saves it', async () => {
    await writeWhileSavesFail(502)
    stopDraftSavers()
    apps.pop()?.unmount()
    server.answer = () => reply({ message: { id: 'd1', status: 'Drafted' } })
    server.asked = []
    handoff.draft = undefined
    await openComposePage()
    expect(document.querySelector<HTMLInputElement>('input[aria-label="Subject"]')?.value).toBe(
      'Brief, again',
    )
    await vi.waitFor(() => expect(server.asked).toContain('update_draft_mail'))
  })

  it('has the text back when a killed browser forgot which draft the page held, but not on Compose', async () => {
    await writeWhileSavesFail(502)
    const subject = () =>
      document.querySelector<HTMLInputElement>('input[aria-label="Subject"]')?.value
    const openAgain = async () => {
      stopDraftSavers()
      apps.pop()?.unmount()
      window.history.replaceState(null, '')
      await openComposePage()
    }
    handoff.draft = undefined
    await openAgain()
    expect(subject()).toBe('')

    handoff.isPageLoad = true
    await openAgain()
    expect(subject()).toBe('Brief, again')
  })

  it('locks the text of one gone from Drafts until it is kept as a new draft', async () => {
    await writeWhileSavesFail(404)
    const isLocked = () =>
      !!document.querySelector('input[aria-label="Subject"]')?.closest('[inert]')
    expect(isLocked()).toBe(true)
    expect(button('Keep as new draft')?.closest('[inert]')).toBeNull()
    button('Keep as new draft')?.click()
    await nextTick()
    expect(isLocked()).toBe(false)
  })
})

describe('sending from the compose page', () => {
  it('locks the page from Send until the answer, and gives it back on a refusal', async () => {
    let answer!: (response: Response) => void
    const held = new Promise<Response>((resolve) => (answer = resolve))
    server.answer = (method) => (method === 'update_draft_mail' ? held : reply({ message: [] }))
    handoff.draft = {
      id: 'draft-1',
      to: [{ email: 'dana@brightwave.example' }],
      subject: 'Re: Brief',
      html_body: '<p>Looks good.</p>',
      in_reply_to: '<brief@brightwave.example>',
      attachments: [],
    }
    await openComposePage()
    const body = document.querySelector<HTMLElement>('.ProseMirror')!
    await vi.waitFor(() => expect(document.activeElement).toBe(body))

    button('Send')!.click()
    await vi.waitFor(() => expect(server.asked).toContain('update_draft_mail'))
    expect(body.closest('[inert]')).not.toBeNull()
    body.blur()

    answer(
      reply({
        message: {
          name: 'draft-1',
          id: 'draft-1',
          status: 'Drafted',
          error: 'Dana’s server refused the address',
          thread_id: null,
          submission_id: null,
          refused_recipients: [],
          send_at: null,
          undo_send_period: null,
        },
      }),
    )

    await vi.waitFor(() => expect(body.closest('[inert]')).toBeNull())
    expect(toasts.error).toHaveBeenCalledWith('Message not sent', {
      description: 'Dana’s server refused the address',
    })
    await vi.waitFor(() => expect(document.activeElement).toBe(body))
  })

  const sendReply = async (from: string) => {
    handoff.draft = {
      id: 'draft-1',
      to: [{ email: 'dana@brightwave.example' }],
      subject: 'Re: Brief',
      html_body: '<p>Looks good.</p>',
      in_reply_to: '<brief@brightwave.example>',
      attachments: [],
    }
    server.answer = (method) =>
      method === 'update_draft_mail'
        ? reply({
            message: {
              name: 'draft-1',
              id: 'draft-1',
              status: 'Submitted',
              error: null,
              thread_id: 'brief',
              submission_id: 'submission-1',
              refused_recipients: [],
              send_at: '2026-11-19T10:00:10Z',
              undo_send_period: 10,
            },
          })
        : method === 'cancel_scheduled_mail'
          ? reply({ message: { id: 'draft-1' } })
          : reply({ message: [] })
    await openComposePage(from)
    button('Send')!.click()
    await vi.waitFor(() => expect(sentToast()).toBeDefined())
  }
  const sentToast = () => toasts.success.mock.calls.find(([message]) => message === 'Message sent')

  it('offers no View for the thread the page goes back to', async () => {
    await sendReply('/mail/account/acc/mailbox/inbox/brief')

    expect(sentToast()![1].action.label).toBe('Undo')
    expect(sentToast()![1].cancel).toBeUndefined()
  })

  it('offers View when the page goes back to somewhere else', async () => {
    await sendReply('/mail/account/acc/mailbox/inbox/other-thread')

    expect(sentToast()![1].cancel.label).toBe('View')
  })

  it('has the thread it goes back to rebuilt once sent, and again once the send is undone', async () => {
    const { threadReloadRequest } = useThreadReload()
    await sendReply('/mail/account/acc/mailbox/inbox/brief')
    expect(threadReloadRequest.value?.threadId).toBe('brief')
    threadReloadRequest.value = undefined

    sentToast()![1].action.onClick()

    await vi.waitFor(() => expect(threadReloadRequest.value?.threadId).toBe('brief'))
    expect(toasts.success).toHaveBeenCalledWith(
      'Message unsent. It is back in your drafts.',
      undefined,
    )
  })
})

describe('where the compose page starts', () => {
  it('puts the caret in To for a reply whose recipients were tapped in the thread', async () => {
    handoff.draft = {
      to: [{ email: 'dana@brightwave.example' }],
      subject: 'Re: Brief',
      in_reply_to: '<brief@brightwave.example>',
      attachments: [],
    }
    handoff.startAt = 'to'

    await openComposePage()

    const to = [...document.querySelectorAll('input')].find(
      (input) => input.type !== 'file' && input.getAttribute('aria-label') !== 'Subject',
    )
    await vi.waitFor(() => expect(document.activeElement).toBe(to))
  })
})
