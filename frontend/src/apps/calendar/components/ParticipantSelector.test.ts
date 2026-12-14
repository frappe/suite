import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, ref } from 'vue'

import ParticipantSelector from '@/apps/calendar/components/ParticipantSelector.vue'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

vi.mock('frappe-ui', async (original) => ({
  ...(await original<object>()),
  Combobox: (
    await import('../../../../../node_modules/frappe-ui/src/components/Combobox/Combobox.vue')
  ).default,
  toast: { error: () => {} },
}))
vi.mock('@/apps/calendar/stores/user', () => ({
  userStore: () => ({ participantIdentities: { data: [] } }),
}))

const requests = vi.hoisted(() => fromPartial<string[]>([]))
vi.hoisted(() => {
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    requests.push(url)
    if (!url.includes('get_email_suggestions')) throw new Error(`Unexpected request: ${url}`)
    const body = input instanceof Request ? await input.clone().text() : String(init?.body ?? '')
    const leo = { name: 'Leo Park', email: 'leo@northwind.test', user_image: '/files/leo.png' }
    // Nothing typed: the people last mailed, which can include a guest and the user.
    const lastMailed = [
      leo,
      { name: 'Mia Chen', email: 'mia@northwind.test' },
      { name: 'Me', email: 'me@northwind.test' },
    ]
    return new Response(JSON.stringify({ message: /"text":""/.test(body) ? lastMailed : [leo] }))
  }
})

Element.prototype.scrollIntoView ??= () => {}

let app: ReturnType<typeof createApp> | undefined
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
  requests.length = 0
})

function mount(props: Record<string, unknown> = {}, guests: unknown[] = []) {
  const participants = ref<unknown[]>(guests)
  const element = document.createElement('div')
  document.body.append(element)
  app = createApp({
    setup: () => () =>
      h(ParticipantSelector, {
        account: 'me@northwind.test',
        modelValue: participants.value,
        'onUpdate:modelValue': (value: unknown[]) => (participants.value = value),
        ...props,
      }),
  })
  app.config.globalProperties.__ = (text: string) => text
  app.mount(element)
  return { participants, element }
}

describe('ParticipantSelector', () => {
  it('keeps the name and photo of a contact picked from the suggestions', async () => {
    const { participants, element } = mount()
    const input = document.querySelector('input')
    if (!input) throw new Error('No participant input')

    input.focus()
    input.value = 'leo'
    input.dispatchEvent(new Event('input', { bubbles: true }))

    const option = await vi.waitFor(
      () => {
        const found = Array.from(document.querySelectorAll('[role="option"]')).find((row) =>
          row.textContent?.includes('leo@northwind.test'),
        )
        if (!(found instanceof HTMLElement)) throw new Error('No suggestion yet')
        return found
      },
      { timeout: 2000 },
    )
    option.click()

    await vi.waitFor(() => expect(participants.value).toHaveLength(1))
    expect(element.textContent).toContain('Leo Park')
    const photo = element.querySelector('img[alt="Leo Park"]')
    expect(photo?.getAttribute('src')).toBe('/files/leo.png')
  })

  it('suggests the people last mailed before anything is typed, leaving out guests and the user', async () => {
    const mia = { email: 'mia@northwind.test', full_name: 'Mia Chen' }
    const { participants, element } = mount(
      { variant: 'inline', excludedEmails: ['me@northwind.test'] },
      [mia],
    )
    const suggestions = () =>
      Array.from(element.querySelectorAll('button')).map((row) => row.textContent ?? '')

    await vi.waitFor(() => expect(element.textContent).toContain('Suggested'))
    expect(suggestions()).toEqual([expect.stringContaining('leo@northwind.test')])

    element.querySelector('button')!.click()
    await vi.waitFor(() => expect(participants.value).toHaveLength(2))
    expect(participants.value[1]).toMatchObject({ email: 'leo@northwind.test' })
    expect(element.textContent).not.toContain('Suggested')
  })

  it('adds each address of a pasted list instead of searching for the whole list', async () => {
    const { participants } = mount()
    const input = document.querySelector('input')
    if (!input) throw new Error('No participant input')

    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', {
      value: { getData: () => 'ana@acme.test bo@acme.test,\ncy@acme.test' },
    })
    input.dispatchEvent(paste)

    await vi.waitFor(() =>
      expect(participants.value).toEqual([
        expect.objectContaining({ email: 'ana@acme.test' }),
        expect.objectContaining({ email: 'bo@acme.test' }),
        expect.objectContaining({ email: 'cy@acme.test' }),
      ]),
    )
    expect(paste.defaultPrevented).toBe(true)
  })
})
