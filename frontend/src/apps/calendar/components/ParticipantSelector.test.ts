import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, ref } from 'vue'

import ParticipantSelector from '@/apps/calendar/components/ParticipantSelector.vue'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

vi.mock('frappe-ui', async (original) => ({
  ...(await original<object>()),
  Combobox: (
    await import('../../../../../node_modules/frappe-ui/src/components/Combobox/Combobox.vue')
  ).default,
  FormControl: (
    await import('../../../../../node_modules/frappe-ui/src/components/FormControl/FormControl.vue')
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
    const lastMailed = [
      leo,
      { name: 'Mia Chen', email: 'mia@northwind.test' },
      { name: 'Me', email: 'me@northwind.test' },
    ]
    if (/"text":""/.test(body)) return new Response(JSON.stringify({ message: lastMailed }))
    return new Response(JSON.stringify({ message: /"text":"leo/.test(body) ? [leo] : [] }))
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

  const type = (text: string) => {
    const input = document.querySelector('input')
    if (!input) throw new Error('No participant input')
    input.focus()
    input.value = text
    input.dispatchEvent(new Event('input', { bubbles: true }))
    return input
  }
  const optionRows = () => Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'))

  it('offers a typed address that is not a contact, and adds it when picked', async () => {
    const { participants } = mount()
    const input = type('info@comatng.test')

    await vi.waitFor(() =>
      expect(optionRows().map((row) => row.textContent)).toEqual([
        expect.stringContaining('info@comatng.test'),
      ]),
    )
    optionRows()[0].click()

    await vi.waitFor(() =>
      expect(participants.value).toEqual([expect.objectContaining({ email: 'info@comatng.test' })]),
    )
    await vi.waitFor(() => expect(input.value).toBe(''))
  })

  it('puts the typed address above a similar contact, so Enter adds what was typed', async () => {
    const { participants } = mount()
    const input = type('leo@northwind.te')

    await vi.waitFor(() => expect(optionRows()).toHaveLength(2), { timeout: 2000 })
    await vi.waitFor(() => expect(optionRows()[0].hasAttribute('data-highlighted')).toBe(true))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }))

    await vi.waitFor(() =>
      expect(participants.value).toEqual([expect.objectContaining({ email: 'leo@northwind.te' })]),
    )
  })

  it('shows unmatched text that is not an address as a row that cannot be picked', async () => {
    mount()
    type('comat')

    await vi.waitFor(
      () => expect(optionRows()[0]?.textContent).toContain('Not a valid email address'),
      { timeout: 2000 },
    )
    expect(optionRows()[0].textContent).toContain('comat')
    expect(optionRows()[0].hasAttribute('data-disabled')).toBe(true)
  })

  it('lists a typed address on the phone guest page', async () => {
    const { participants, element } = mount({ variant: 'inline' })
    type('info@comatng.test')

    const row = await vi.waitFor(() => {
      const found = Array.from(element.querySelectorAll('button')).find((button) =>
        button.textContent?.includes('info@comatng.test'),
      )
      if (!found) throw new Error('No typed address row')
      return found
    })
    row.click()

    await vi.waitFor(() =>
      expect(participants.value).toEqual([expect.objectContaining({ email: 'info@comatng.test' })]),
    )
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
