import { describe, expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'

import PlainTextBody from '@/apps/mail/components/PlainTextBody.vue'
import { mailDatesLoaded } from '@/apps/mail/composables/useMailDates'

const sentAt = '2026-11-16T09:00:00Z'

const mount = (text: string, props: Record<string, unknown> = {}) => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(PlainTextBody, { text, ...props })
  app.config.globalProperties.__ = (message: string) => message
  app.mount(root)
  return root
}
const read = async () => {
  await mailDatesLoaded()
  await nextTick()
}
const marks = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('[role="button"]')].map((mark) => mark.textContent)

describe('dates in a mail sent as text', () => {
  const text =
    'Can we meet Thursday at 3pm? Notes at https://example.com/tomorrow-10:30\n\n' +
    'On Mon, 16 Nov 2026 at 09:00, Lena wrote:\n> Friday 10am works?'

  it('marks the dates in the writer’s own words, not in a link, the quote or its lead line', async () => {
    const root = mount(text, { sentAt })
    await read()
    expect(marks(root)).toEqual(['Thursday at 3pm'])
    expect(root.textContent).toContain('Can we meet Thursday at 3pm? Notes at')
  })

  it('asks for an event at the date picked', async () => {
    const onPickDate = vi.fn()
    const root = mount(text, { sentAt, onPickDate })
    await read()
    expect(marks(root)).toHaveLength(1)
    root.querySelector<HTMLElement>('[role="button"]')!.click()
    expect(onPickDate).toHaveBeenCalledWith(
      expect.objectContaining({ start: { date: '2026-11-19', time: expect.any(String) } }),
    )
  })

  it('lets a drag that starts on a date select text, and opens nothing for it', async () => {
    const onPickDate = vi.fn()
    const root = mount(text, { sentAt, onPickDate })
    await read()
    expect(marks(root)).toHaveLength(1)
    const mark = root.querySelector<HTMLElement>('[role="button"]')!
    const at = (type: string, x: number) =>
      mark.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 10 }))
    at('pointerdown', 10)
    expect(mark.hasAttribute('tabindex')).toBe(false)
    at('pointerup', 120)
    at('click', 120)
    expect(onPickDate).not.toHaveBeenCalled()
    expect(mark.getAttribute('tabindex')).toBe('0')
  })

  it('takes a click with no press of its own, as a screen reader makes, for a pick', async () => {
    const onPickDate = vi.fn()
    const root = mount(text, { sentAt, onPickDate })
    await read()
    expect(marks(root)).toHaveLength(1)
    const mark = root.querySelector<HTMLElement>('[role="button"]')!
    for (const type of ['pointerdown', 'pointerup', 'click'])
      mark.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 10, clientY: 10 }))
    mark.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 300, clientY: 10 }))
    expect(onPickDate).toHaveBeenCalledTimes(2)
  })

  it('marks nothing when it is not offered as an event', async () => {
    const root = mount(text)
    await read()
    expect(marks(root)).toEqual([])
  })
})

it('hands a web link to its thread when asked to, however it is clicked, and leaves an address alone', () => {
  const onOpenLink = vi.fn()
  const root = mount('See www.lantern.example or priya@lantern.example', {
    askBeforeLinks: true,
    onOpenLink,
  })
  const [web, address] = [...root.querySelectorAll('a')]
  const click = (link: Element, type: string, button: number) =>
    !link.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button }))

  expect(click(web, 'click', 0)).toBe(true)
  expect(click(web, 'auxclick', 1)).toBe(true)
  expect(onOpenLink.mock.calls).toEqual([
    ['https://www.lantern.example/'],
    ['https://www.lantern.example/'],
  ])
  expect(click(address, 'click', 0)).toBe(false)
  expect(onOpenLink).toHaveBeenCalledTimes(2)
})
