import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { stopDraftSavers } from '@/apps/mail/composables/draftSaver'
import { listDraftCopies } from '@/apps/mail/utils/draftCopies'
import { translate } from '@/platform/translation'

import SendMail from './SendMail.vue'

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
    Dialog: shut,
    ErrorMessage: shut,
    FormControl: shut,
    toast: { ...toasts, dismiss: vi.fn(), warning: vi.fn(), info: vi.fn() },
  }
})
const { none } = vi.hoisted(() => ({ none: () => ({ default: { render: () => null } }) }))
vi.mock('@/apps/mail/components/Modals/ContactsModal.vue', none)
vi.mock('@/apps/mail/components/lazyComposeEditor', async () => ({
  LazyComposeMailEditor: (await import('@/apps/mail/components/ComposeMailEditor.vue')).default,
}))
vi.mock('@/apps/mail/components/Modals/ScheduleSendModal.vue', none)
const pickFiles = vi.hoisted(() => vi.fn())
vi.mock('@/apps/drive', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/apps/drive')>()),
  useDriveDialogs: () => ({ pickFiles }),
}))
vi.mock('@/apps/mail/router', () => ({ default: {} }))
vi.mock('@/apps/mail/utils/accountScope', async () => {
  const { computed } = await import('vue')
  const scope = () => ({
    accountId: computed(() => 'acc'),
    account: computed(() => ({ default_outgoing_email: 'maya@example.com' })),
    identities: computed(() => ({ data: [{ email: 'maya@example.com', _name: 'Maya' }] })),
    mailboxIds: computed(() => ({ sent: 'e' })),
  })
  return { injectAccountScope: scope, provideAccountScope: scope }
})

Element.prototype.scrollIntoView = () => {}
Range.prototype.getClientRects = () => fromPartial<DOMRectList>({ length: 0, item: () => null })
Range.prototype.getBoundingClientRect = () => new DOMRect()

const apps: ReturnType<typeof createApp>[] = []
beforeEach(() => {
  localStorage.clear()
  server.asked = []
  toasts.error.mockReset()
  toasts.success.mockReset()
  pickFiles.mockReset()
})
afterEach(() => {
  stopDraftSavers()
  for (const app of apps.splice(0)) app.unmount()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

async function openComposer({ startMinimised = false, restored = false } = {}) {
  const show = ref(true)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
  })
  await router.push('/mail')
  const app = createApp({
    render: () =>
      h(SendMail, {
        modelValue: show.value,
        'onUpdate:modelValue': (open: boolean) => (show.value = open),
        startMinimised,
        mailDetails: {
          id: 'draft-1',
          to: [{ email: 'dana@brightwave.example' }],
          subject: 'Brief',
          html_body: '<p>See the brief.</p>',
          attachments: [],
          restored,
        },
      }),
  })
  app.config.globalProperties.__ = translate
  app.provide('$user', { data: { name: 'maya@example.com', undo_send_period: 10 } })
  app.use(router)
  app.mount(document.body.appendChild(document.createElement('div')))
  apps.push(app)
  await vi.waitFor(() => expect(button('Close')).not.toBeNull())
}

const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
  ) ?? null
const type = async (field: HTMLInputElement, text: string) => {
  field.focus()
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

describe('typing a recipient', () => {
  const toField = () => document.querySelector<HTMLInputElement>('[data-recipient-input] input')!
  const chips = () =>
    [...document.querySelectorAll('[data-recipient-input] button .truncate')].map((name) =>
      name.textContent?.trim(),
    )
  const pressEnter = async (field: HTMLInputElement) => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
  }

  it('keeps an address that is not one, and adds no recipient for it', async () => {
    server.answer = () => reply({ message: [] })
    await openComposer()

    await type(toField(), 'jordan@northwind')
    await vi.waitFor(() => expect(document.body.textContent).toContain('Not a valid email address'))
    await pressEnter(toField())

    expect(toField().value).toBe('jordan@northwind')
    expect(chips()).toEqual(['dana@brightwave.example'])
  })

  it('adds a full address as a recipient', async () => {
    server.answer = () => reply({ message: [] })
    await openComposer()

    await type(toField(), 'jordan@northwind.example')
    await vi.waitFor(() => expect(document.body.textContent).toContain('jordan@northwind.example'))
    await pressEnter(toField())

    await vi.waitFor(() =>
      expect(chips()).toEqual(['dana@brightwave.example', 'jordan@northwind.example']),
    )
  })
})

describe('a draft brought back after a reload', () => {
  const isMinimised = () => document.querySelector('[aria-label="Restore"]') !== null

  it('waits minimised under its subject and saves itself', async () => {
    server.answer = (method) =>
      reply({
        message:
          method === 'update_draft_mail'
            ? {
                name: 'draft-2',
                id: 'draft-2',
                status: 'Drafted',
                error: null,
                thread_id: null,
                submission_id: null,
                refused_recipients: [],
                send_at: null,
                undo_send_period: null,
              }
            : [],
      })
    await openComposer({ startMinimised: true, restored: true })
    expect(isMinimised()).toBe(true)
    await vi.waitFor(() => expect(server.asked).toContain('update_draft_mail'))
    expect(document.querySelector('h2')?.textContent?.trim()).toBe('Brief')
  })

  it('opens up when the draft is gone from Drafts, to ask what to do with the text', async () => {
    server.answer = (method) =>
      method === 'update_draft_mail'
        ? reply({ exc_type: 'DoesNotExistError' }, 404)
        : reply({ message: [] })
    await openComposer({ startMinimised: true, restored: true })
    await vi.waitFor(() => expect(isMinimised()).toBe(false))
  })
})

describe('the Attach menu', () => {
  const menuItem = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (el) => el.textContent?.trim() === label,
    )
  const chooseFromAttach = async (item: string) => {
    button('Attach')!.dispatchEvent(
      new MouseEvent('pointerdown', { button: 0, bubbles: true, cancelable: true }),
    )
    await vi.waitFor(() => expect(menuItem(item)).toBeDefined())
    menuItem(item)!.click()
    await nextTick()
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

  it('opens the device file chooser from Upload from computer', async () => {
    server.answer = () => reply({ message: [] })
    await openComposer()
    const chooserOpened = watchFileChooser()

    await chooseFromAttach('Upload from computer')

    expect(chooserOpened).toHaveLength(1)
    expect(pickFiles).not.toHaveBeenCalled()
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
    await openComposer()
    const chooserOpened = watchFileChooser()

    await chooseFromAttach('Attach from Drive')

    expect(pickFiles).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(document.body.textContent).toContain('Invoice.pdf'))
    expect(server.asked).toContain('attach_drive_files')
    expect(chooserOpened).toHaveLength(0)
  })
})

describe('leaving with the composer open while a save is out', () => {
  const saved = () =>
    reply({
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
  const refused = () => reply({ exc_type: 'ValidationError', _server_messages: '[]' }, 417)
  const saves = () => server.asked.filter((method) => method === 'update_draft_mail')

  async function openOwn(where: 'window' | 'thread') {
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
    })
    await router.push('/mail')
    const mailDetails = {
      id: 'draft-1',
      to: [{ email: 'dana@brightwave.example' }],
      subject: 'Brief',
      html_body: '<p>See the brief.</p>',
      attachments: [],
    }
    const ComposeMailEditor = (await import('./ComposeMailEditor.vue')).default
    const app = createApp({
      render: () =>
        where === 'window'
          ? h(SendMail, { modelValue: true, mailDetails })
          : h(ComposeMailEditor, {
              modelValue: true,
              isInThread: true,
              reloadMails: () => {},
              mailDetails,
            }),
    })
    app.config.globalProperties.__ = translate
    app.provide('$user', { data: { name: 'maya@example.com', undo_send_period: 10 } })
    app.use(router)
    app.mount(document.body.appendChild(document.createElement('div')))
    apps.push(app)
    const subject = await vi.waitFor(() => {
      const field = [...document.querySelectorAll('input')].find((input) => input.value === 'Brief')
      expect(field).toBeDefined()
      return field!
    })
    return { subject, leave: () => app.unmount() }
  }

  it.each([
    ['Mail’s own window', 'saved', 'window', saved],
    ['Mail’s own window', 'refused', 'window', refused],
    ['a thread’s reply', 'saved', 'thread', saved],
    ['a thread’s reply', 'refused', 'thread', refused],
  ] as const)(
    '%s, its save %s, still saves the last words quietly, or keeps them on this device',
    async (_, outcome, where, answer) => {
      const { subject, leave } = await openOwn(where)
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      let release!: () => void
      const held = new Promise<void>((resolve) => (release = resolve))
      onTestFinished(release)
      server.answer = async (method) => {
        if (method !== 'update_draft_mail') return reply({ message: [] })
        await held
        return answer()
      }
      await type(subject, 'Brief, v2')
      await vi.advanceTimersByTimeAsync(2_000)
      expect(saves()).toHaveLength(1)
      await type(subject, 'Brief, v3')

      leave()
      release()
      await vi.advanceTimersByTimeAsync(2_000)
      expect(saves()).toHaveLength(2)

      const said = [...toasts.success.mock.calls, ...toasts.error.mock.calls].map(
        ([message]) => message,
      )
      expect(said).toEqual([])
      const kept = listDraftCopies('maya@example.com').map((copy) => copy.mail.subject)
      expect(kept).toEqual(outcome === 'refused' ? ['Brief, v3'] : [])
    },
  )
})

describe('sending a reply in a thread', () => {
  const answered = (error: string | null) =>
    reply({
      message: {
        name: 'draft-1',
        id: 'draft-1',
        status: error ? 'Drafted' : 'Submitted',
        error,
        thread_id: 'thread-1',
        submission_id: null,
        refused_recipients: [],
        send_at: null,
        undo_send_period: 10,
      },
    })

  async function sendHeld() {
    let answer!: (response: Response) => void
    const held = new Promise<Response>((resolve) => (answer = resolve))
    onTestFinished(() => answer(answered(null)))
    server.answer = (method) => (method === 'update_draft_mail' ? held : reply({ message: [] }))
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:any(.*)*', component: { render: () => null } }],
    })
    await router.push('/mail')
    const ComposeMailEditor = (await import('./ComposeMailEditor.vue')).default
    const app = createApp({
      render: () =>
        h(ComposeMailEditor, {
          modelValue: true,
          isInThread: true,
          reloadMails: () => {},
          mailDetails: {
            id: 'draft-1',
            to: [{ email: 'dana@brightwave.example' }],
            subject: 'Re: Brief',
            html_body: '<p>Looks good.</p>',
            in_reply_to: '<brief@brightwave.example>',
            attachments: [],
          },
        }),
    })
    app.config.globalProperties.__ = translate
    app.provide('$user', { data: { name: 'maya@example.com', undo_send_period: 10 } })
    app.use(router)
    app.mount(document.body.appendChild(document.createElement('div')))
    apps.push(app)
    const body = await vi.waitFor(() => {
      const editable = document.querySelector<HTMLElement>('.ProseMirror')
      expect(editable).not.toBeNull()
      return editable!
    })
    await vi.waitFor(() => expect(document.activeElement).toBe(body))
    body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, metaKey: true, bubbles: true }),
    )
    await vi.waitFor(() => expect(server.asked).toContain('update_draft_mail'))
    return { body, answer }
  }
  const heardByThePage = () => {
    const heard: string[] = []
    const listen = (e: KeyboardEvent) => heard.push(e.key)
    window.addEventListener('keydown', listen)
    onTestFinished(() => window.removeEventListener('keydown', listen))
    return heard
  }
  const press = (key: string) =>
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))

  it('locks the reply and its shortcuts until a refusal restores focus', async () => {
    const { body, answer } = await sendHeld()
    expect(body.closest('[inert]')).not.toBeNull()
    const heard = heardByThePage()
    body.blur()
    press('e')
    press('Backspace')
    expect(heard).toEqual([])

    answer(answered('Dana’s server refused the address'))

    await vi.waitFor(() => expect(body.closest('[inert]')).toBeNull())
    expect(toasts.error).toHaveBeenCalledWith('Message not sent', {
      description: 'Dana’s server refused the address',
    })
    await vi.waitFor(() => expect(document.activeElement).toBe(body))
    press('a')
    expect(heard).toEqual(['a'])
  })
})
