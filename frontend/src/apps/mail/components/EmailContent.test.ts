import { JSDOM } from 'jsdom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'

import EmailContent from '@/apps/mail/components/EmailContent.vue'
import { mailDatesLoaded } from '@/apps/mail/composables/useMailDates'
import {
  allowsInline,
  allowsLoad,
  headPolicy,
  type Fetch,
} from '@/apps/mail/utils/contentPolicy.test-support'

interface Theme {
  value: 'light' | 'dark'
}
const theme = vi.hoisted((): Theme => ({ value: 'light' }))
const platform = vi.hoisted(() => ({ mac: true }))

vi.mock('@/apps/mail/utils', () => ({
  analyzeRemoteAssets: () => ({ images: 0, hasRemote: false }),
  blockRemoteAssets: (html: string) => html,
  get isMac() {
    return platform.mac
  },
}))

vi.mock('@/apps/mail/utils/composables', () => ({
  useTheme: () => ({ dataTheme: theme }),
  useScreenSize: () => ({ isMobile: { value: false } }),
  useComposeMail: () => ({ requestCompose: () => {} }),
}))

const mounted: App[] = []

const mount = (content = '<p>A message with a body.</p>', props: Record<string, unknown> = {}) => {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(EmailContent, { content, ...props })
  app.mount(root)
  mounted.push(app)
  return root
}

const frame = (root: HTMLElement) => root.querySelector('iframe')
const rendered = (root: HTMLElement) =>
  new DOMParser().parseFromString(frame(root)!.getAttribute('srcdoc')!, 'text/html')
const stylesheets = (doc: Document) =>
  [...doc.querySelectorAll('style')].map((style) => style.textContent).join('\n')
const waiting = (root: HTMLElement) => frame(root)!.classList.contains('invisible')

type Pane = {
  width: number
  content: number | ((body: number) => number)
  height?: number | ((message: Document) => number)
  reach?: number
  laidOut?: boolean
  column?: (el: HTMLElement) => number
}
const framed = (root: HTMLElement, pane: Pane) => {
  const box = (message: Document) =>
    pane.laidOut === false
      ? { width: 0, height: 0 }
      : {
          width: pane.width,
          height: typeof pane.height === 'function' ? pane.height(message) : (pane.height ?? 0),
        }
  let watcher = () => {}
  let watched = { width: 0, height: 0 }
  const { window: inner } = new JSDOM(frame(root)!.getAttribute('srcdoc')!, {
    runScripts: 'dangerously',
    beforeParse(window) {
      const bodyWidth = () => {
        const { body, documentElement } = window.document
        return (
          parseFloat(body.style.width) ||
          parseFloat(documentElement.style.width) ||
          pane.width / (Number(body.style.zoom) || 1)
        )
      }
      const measure = (pick: () => number, inside?: (el: HTMLElement) => number) => ({
        get(this: HTMLElement) {
          return this === this.ownerDocument.documentElement ? pick() : (inside?.(this) ?? 0)
        },
      })
      Object.defineProperty(
        window.Element.prototype,
        'clientWidth',
        measure(() => pane.width, pane.column),
      )
      Object.defineProperty(
        window.Element.prototype,
        'scrollWidth',
        measure(() =>
          pane.laidOut === false
            ? 0
            : typeof pane.content === 'number'
              ? pane.content
              : pane.content(bodyWidth()),
        ),
      )
      Object.defineProperty(window.HTMLBodyElement.prototype, 'getBoundingClientRect', {
        value: () => ({ width: bodyWidth() }),
      })
      Object.defineProperty(window.HTMLHtmlElement.prototype, 'scrollHeight', {
        get: () => pane.reach ?? box(window.document).height,
      })
      Object.defineProperty(window.HTMLHtmlElement.prototype, 'getBoundingClientRect', {
        value: () => box(window.document),
      })
      Object.assign(window, {
        ResizeObserver: class {
          constructor(changed: () => void) {
            watcher = changed
          }
          observe() {}
        },
      })
      Object.defineProperty(window, 'parent', {
        value: {
          postMessage: (data: unknown) =>
            globalThis.window.dispatchEvent(
              new MessageEvent('message', { data, source: frame(root)!.contentWindow }),
            ),
        },
      })
    },
  })
  const settle = () => {
    const now = box(inner.document)
    if (now.width === watched.width && now.height === watched.height) return
    watched = now
    watcher()
  }
  return { window: inner, settle }
}

const REPLY =
  '<div>Thanks, will do.</div><blockquote type="cite"><div>On 4 Feb, Ana wrote:</div><div>Can you send it?</div></blockquote>'

beforeEach(() => {
  window.__ = (message: string) => message
  theme.value = 'light'
  platform.mac = true
  document.body.innerHTML = ''
})

afterEach(() => {
  mounted.splice(0).forEach((app) => app.unmount())
})

describe('EmailContent', () => {
  it('gives large text, like the emoji of a Gmail reaction, lines as tall as itself', async () => {
    const root = mount('<p style="font-size:50px;margin:0">🙏</p>')
    await nextTick()

    const { window: inner } = new JSDOM(frame(root)!.getAttribute('srcdoc')!)
    const { lineHeight } = inner.getComputedStyle(inner.document.body)

    expect(Number(lineHeight)).toBeGreaterThan(1.2)
  })

  it("folds away an Apple Mail reply's quoted trail", async () => {
    const root = mount(REPLY)
    await nextTick()

    const doc = new DOMParser().parseFromString(frame(root)!.getAttribute('srcdoc')!, 'text/html')
    expect(doc.querySelector('.quote-toggle')).not.toBeNull()
    expect(doc.querySelector('blockquote')!.classList).toContain('quote-hidden')
  })

  const frameKeys = (root: HTMLElement, forwarded = vi.fn()) => {
    const srcdoc = new DOMParser().parseFromString(
      frame(root)!.getAttribute('srcdoc')!,
      'text/html',
    )
    const script = [...srcdoc.querySelectorAll('script')].find((s) =>
      s.textContent?.includes("'keydown'"),
    )!.textContent!
    const inner = document.implementation.createHTMLDocument('')
    const frameWindow = { parent: { postMessage: forwarded }, addEventListener: () => {} }
    new Function('window', 'document', script)(frameWindow, inner)
    return (init: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true })
      inner.body.dispatchEvent(event)
      return event.defaultPrevented
    }
  }

  it('keeps ⌘P inside a message from the browser on a Mac, and still hands it to the thread', async () => {
    const root = mount()
    await nextTick()
    const forwarded = vi.fn()
    const press = frameKeys(root, forwarded)

    expect(press({ key: 'p', metaKey: true })).toBe(true)
    expect(press({ key: 'p', ctrlKey: true })).toBe(false)
    expect(press({ key: 'p' })).toBe(false)
    expect(press({ key: 'f', metaKey: true })).toBe(false)
    expect(forwarded).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'keyboard', eventType: 'keydown', key: 'p', metaKey: true }),
      '*',
    )
  })

  it('keeps Ctrl+P inside a message from the browser off a Mac, and leaves ⌘P alone', async () => {
    platform.mac = false
    const root = mount()
    await nextTick()
    const press = frameKeys(root)

    expect(press({ key: 'p', ctrlKey: true })).toBe(true)
    expect(press({ key: 'p', metaKey: true })).toBe(false)
  })

  it("replays a key pressed in its own message once, and not a key from any other window's", async () => {
    const first = mount()
    mount()
    await nextTick()
    const presses = vi.fn()
    document.addEventListener('keydown', presses)
    const send = (source: Window | null) =>
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'keyboard', eventType: 'keydown', key: 'p', metaKey: true },
          source,
        }),
      )

    send(frame(first)!.contentWindow)
    expect(presses).toHaveBeenCalledTimes(1)

    send(null)
    expect(presses).toHaveBeenCalledTimes(1)
    document.removeEventListener('keydown', presses)
  })
})

describe('EmailContent makes its frame as tall as its message', () => {
  it('lays out the frame while it waits, then shows it at the measured height', async () => {
    const root = mount()
    await nextTick()

    expect(frame(root)).not.toBeNull()
    expect(frame(root)!.style.display).not.toBe('none')
    expect(waiting(root)).toBe(true)
    expect(frame(root)!.style.height).toBe('1px')

    framed(root, { width: 600, content: 600, height: 420 }).settle()
    await nextTick()

    expect(frame(root)!.style.height).toBe('420px')
    expect(waiting(root)).toBe(false)
  })

  it('grows when the quoted trail is shown, and shrinks back when it is hidden again', async () => {
    const root = mount(REPLY)
    await nextTick()
    const { window, settle } = framed(root, {
      width: 600,
      content: 600,
      height: (message) => (message.querySelector('blockquote.quote-hidden') ? 120 : 900),
    })
    const toggle = window.document.querySelector<HTMLElement>('.quote-toggle')!
    settle()
    await nextTick()
    expect(frame(root)!.style.height).toBe('120px')

    toggle.click()
    settle()
    await nextTick()
    expect(frame(root)!.style.height).toBe('900px')

    toggle.click()
    settle()
    await nextTick()
    expect(frame(root)!.style.height).toBe('120px')
  })

  it('follows the message as it is laid out again, never a pixel short of it', async () => {
    const root = mount()
    await nextTick()
    const pane: Pane = { width: 600, content: 600, height: 420 }
    const { settle } = framed(root, pane)
    settle()

    Object.assign(pane, { width: 360, height: 1310.25 })
    settle()
    await nextTick()

    expect(frame(root)!.style.height).toBe('1311px')
  })

  it('makes room for content drawn below the rest of the message', async () => {
    const root = mount()
    await nextTick()

    framed(root, { width: 600, content: 600, height: 48, reach: 700 }).settle()
    await nextTick()

    expect(frame(root)!.style.height).toBe('700px')
  })

  it('shows a message whose frame learns its width late, without waiting to be drawn', async () => {
    const root = mount()
    await nextTick()
    const pane: Pane = { width: 600, content: 600, height: 240, laidOut: false }
    const { window: inner } = framed(root, pane)
    await new Promise((loaded) => inner.addEventListener('load', loaded))
    expect(waiting(root)).toBe(true)

    pane.laidOut = true
    await vi.waitFor(() => expect(waiting(root)).toBe(false))
    expect(frame(root)!.style.height).toBe('240px')
  })

  it('stays hidden until a collapsed message is opened', async () => {
    const root = mount()
    await nextTick()
    const pane: Pane = { width: 600, content: 600, height: 420, laidOut: false }
    const { settle } = framed(root, pane)
    settle()
    await nextTick()
    expect(waiting(root)).toBe(true)

    Object.assign(pane, { laidOut: true })
    settle()
    await nextTick()
    expect(frame(root)!.style.height).toBe('420px')
    expect(waiting(root)).toBe(false)
  })

  it('keeps its height while its message is collapsed, to open at it again', async () => {
    const root = mount()
    await nextTick()
    const pane: Pane = { width: 600, content: 600, height: 420 }
    const { settle } = framed(root, pane)
    settle()

    Object.assign(pane, { laidOut: false })
    settle()
    await nextTick()

    expect(frame(root)!.style.height).toBe('420px')
    expect(waiting(root)).toBe(false)
  })

  it('measures a message by its content when its own sheet says to fill the window', async () => {
    const root = mount(
      '<style>html, body { height: 100% !important; }</style><p>A short message.</p>',
    )
    await nextTick()

    const { window } = framed(root, { width: 600, content: 600 })
    const { documentElement, body } = window.document
    expect(window.getComputedStyle(documentElement).height).toBe('auto')
    expect(window.getComputedStyle(body).height).toBe('auto')
  })

  it("takes its height from its own frame only, not from another message's or a stranger", async () => {
    const first = mount()
    const second = mount()
    await nextTick()
    const report = (source: Window | null) =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'height', height: 5000 }, source }),
      )

    report(frame(second)!.contentWindow)
    report(null)
    await nextTick()

    expect(frame(first)!.style.height).toBe('1px')
    expect(waiting(first)).toBe(true)
    expect(frame(second)!.style.height).toBe('5000px')
  })

  it('ignores a height that is not a length', async () => {
    const root = mount()
    await nextTick()

    for (const height of ['tall', Number.NaN, Number.POSITIVE_INFINITY, -40, null])
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'height', height },
          source: frame(root)!.contentWindow,
        }),
      )
    await nextTick()

    expect(frame(root)!.style.height).toBe('1px')
    expect(waiting(root)).toBe(true)
  })
})

describe('dates in a message', () => {
  const sentAt = '2026-11-16T09:00:00Z'
  const shown = async (root: HTMLElement) => {
    await mailDatesLoaded()
    await vi.waitFor(() => expect(frame(root)?.getAttribute('srcdoc')).toBeTruthy())
    return new DOMParser().parseFromString(frame(root)!.getAttribute('srcdoc')!, 'text/html')
  }

  it('marks a date in its own words for the reader to pick, and nothing in its links or code', async () => {
    const root = mount(
      '<p>Can we meet Thursday at 3pm?</p><p><a href="https://example.com">tomorrow 10:30</a> <code>20 Nov 14:00</code></p>',
      { sentAt },
    )
    const doc = await shown(root)
    expect([...doc.querySelectorAll('[data-mail-date]')].map((mark) => mark.textContent)).toEqual([
      'Thursday at 3pm',
    ])
  })

  it('asks for an event at the date picked in its frame', async () => {
    const onPickDate = vi.fn()
    const root = mount('<p>Can we meet Thursday at 3pm?</p>', { sentAt, onPickDate })
    await shown(root)
    const own = frame(root)
    if (!(own instanceof HTMLIFrameElement)) throw new Error('no frame')
    const pick = (source: Window | null) =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'mail-date', index: '0' }, source }),
      )

    pick(window)
    expect(onPickDate).not.toHaveBeenCalled()

    pick(own.contentWindow)
    expect(onPickDate).toHaveBeenCalledWith(
      expect.objectContaining({ start: expect.objectContaining({ date: '2026-11-19' }) }),
    )
  })

  it('marks nothing when it is not offered as an event', async () => {
    const root = mount('<p>Can we meet Thursday at 3pm?</p>')
    await mailDatesLoaded()
    await nextTick()
    const doc = new DOMParser().parseFromString(frame(root)!.getAttribute('srcdoc')!, 'text/html')
    expect(doc.querySelector('[data-mail-date]')).toBeNull()
  })

  const inFrame = async (content: string) => {
    const root = mount(content, { sentAt })
    await shown(root)
    const dom = new JSDOM(frame(root)!.getAttribute('srcdoc')!, {
      runScripts: 'dangerously',
      beforeParse: (window) =>
        Object.assign(window, {
          ResizeObserver: class {
            observe() {}
          },
        }),
    })
    const posted = vi.fn()
    const opened = vi.fn()
    dom.window.postMessage = posted
    dom.window.open = opened
    const press = (element: Element) =>
      !element.dispatchEvent(
        new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }),
      )
    const pointer = (type: string, element: Element, x: number) =>
      element.dispatchEvent(
        new dom.window.MouseEvent(type, { bubbles: true, clientX: x, clientY: 10 }),
      )
    const drag = (element: Element, from: number, to: number, during = () => {}) => {
      pointer('pointerdown', element, from)
      during()
      pointer('pointerup', element, to)
      pointer('click', element, to)
    }
    return {
      document: dom.window.document,
      window: dom.window,
      posted,
      opened,
      press,
      drag,
      pointer,
    }
  }

  it('asks the app for an event when a date is pressed, and does nothing else with the press', async () => {
    const { document, posted, press } = await inFrame('<p>Can we meet Thursday at 3pm?</p>')
    const mark = document.querySelector('[data-mail-date]')!
    expect(press(mark)).toBe(true)
    expect(posted).toHaveBeenCalledWith({ type: 'mail-date', index: '0' }, '*')
  })

  it('lets a drag that starts on a date select text, and opens nothing for it', async () => {
    const { document, posted, drag } = await inFrame('<p>Can we meet Thursday at 3pm?</p>')
    const mark = document.querySelector('[data-mail-date]')!
    drag(mark, 10, 120, () => expect(mark.hasAttribute('tabindex')).toBe(false))
    expect(posted).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'mail-date' }), '*')
    expect(mark.getAttribute('tabindex')).toBe('0')
  })

  it('takes a click with no press of its own, as a screen reader makes, for a pick', async () => {
    const { document, posted, pointer } = await inFrame(
      '<p>Can we meet Thursday at 3pm?</p><p>Elsewhere.</p>',
    )
    pointer('pointerdown', document.querySelectorAll('p')[1], 300)
    pointer('pointerup', document.querySelectorAll('p')[1], 300)
    pointer('click', document.querySelectorAll('p')[1], 300)
    pointer('click', document.querySelector('[data-mail-date]')!, 0)
    expect(posted.mock.calls.filter(([data]) => data.type === 'mail-date')).toEqual([
      [{ type: 'mail-date', index: '0' }, '*'],
    ])
  })

  it('puts a date back in the Tab order when a drag from it is let go outside the frame', async () => {
    const { document, pointer } = await inFrame('<p>Can we meet Thursday at 3pm?</p>')
    const mark = document.querySelector('[data-mail-date]')!
    pointer('pointerdown', mark, 10)
    expect(mark.hasAttribute('tabindex')).toBe(false)
    pointer('pointermove', document.body, 50)
    expect(mark.getAttribute('tabindex')).toBe('0')
  })

  it('takes a tap in place for a pick', async () => {
    const { document, posted, drag } = await inFrame('<p>Can we meet Thursday at 3pm?</p>')
    drag(document.querySelector('[data-mail-date]')!, 10, 12)
    expect(posted).toHaveBeenCalledWith({ type: 'mail-date', index: '0' }, '*')
  })

  it('does not take a press that ends a selection for a pick', async () => {
    const { document, window, posted, press } = await inFrame('<p>Can we meet Thursday at 3pm?</p>')
    window.getSelection()!.selectAllChildren(document.querySelector('p')!)
    press(document.querySelector('[data-mail-date]')!)
    expect(posted).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'mail-date' }), '*')
  })

  it('gives a mail that forges a date around a link no way past the link handling', async () => {
    const { document, posted, opened, press } = await inFrame(
      '<p><span data-mail-date="0"><a href="https://evil.example/" target="_top">Invoice</a></span></p>' +
        '<p>Can we meet Thursday at 3pm?</p>',
    )
    const link = document.querySelector('a')!
    expect(link.closest('[data-mail-date]')).toBeNull()
    expect(press(link)).toBe(true)
    expect(opened).toHaveBeenCalledWith('https://evil.example/', '_blank', 'noopener,noreferrer')
    expect(posted).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'mail-date' }), '*')
  })
})

describe('EmailContent asks before it opens a link of a first-time sender', () => {
  const LINKS = '<a href="https://evil.example/login">Sign in</a><a href="tel:+15550100">Call</a>'

  it('hands a web link to its thread however it is clicked, and opens the rest itself', async () => {
    const onOpenLink = vi.fn()
    const root = mount(LINKS, { askBeforeLinks: true, onOpenLink })
    await nextTick()
    const told = vi.spyOn(frame(root)!.contentWindow!, 'postMessage')
    const { window: inner } = framed(root, { width: 400, content: 400 })
    const opened = vi.fn()
    Object.assign(inner, { open: opened })
    for (const [data] of told.mock.calls) {
      const event = new inner.MessageEvent('message', { data })
      Object.defineProperty(event, 'source', { value: inner.parent })
      inner.dispatchEvent(event)
    }
    const [web, phone] = [...inner.document.querySelectorAll('a')]
    const click = (link: Element, type: string, button: number) =>
      link.dispatchEvent(new inner.MouseEvent(type, { bubbles: true, cancelable: true, button }))

    click(web, 'click', 0)
    expect(click(web, 'auxclick', 1)).toBe(false)
    expect(onOpenLink.mock.calls).toEqual([
      ['https://evil.example/login'],
      ['https://evil.example/login'],
    ])
    expect(opened).not.toHaveBeenCalled()

    click(phone, 'click', 0)
    expect(opened).toHaveBeenCalledWith('tel:+15550100', '_blank', 'noopener,noreferrer')
    expect(onOpenLink).toHaveBeenCalledTimes(2)
  })
})

describe('EmailContent widens a column too narrow for its words', () => {
  const CELL = 'padding: 0px 40px; font-size: 14px; width: 25%;'
  const squeezed = (pane: Pane) => (el: HTMLElement) => {
    if (el.tagName !== 'TH') return 0
    return pane.width > 640 ? 600 : el.style.width === '100%' ? 344 : 86
  }
  const laidOut = async (cells: string) => {
    const root = mount(`<table><tbody><tr>${cells}</tr></tbody></table>`)
    await nextTick()
    const pane: Pane = { width: 590, content: 590 }
    pane.column = squeezed(pane)
    const { window } = framed(root, pane)
    return { pane, window, cell: window.document.querySelector('th')! }
  }

  it('gives it the full width, and its own back once the pane has room', async () => {
    const { pane, window, cell } = await laidOut(
      `<th style="${CELL} display: inline-block;">You have received this update</th>`,
    )
    expect(cell.style.width).toBe('100%')

    pane.width = 800
    window.dispatchEvent(new window.Event('resize'))
    expect(cell.style.width).toBe('25%')
  })

  it('leaves cells that share a row as they were sent', async () => {
    const { cell } = await laidOut(
      `<th style="${CELL}">Quantity</th><th style="${CELL}">Description</th>`,
    )
    expect(cell.style.width).toBe('25%')
  })
})

const fixtures = import.meta.glob<string>('./fixtures/rendering/*.html', {
  query: '?raw',
  import: 'default',
  eager: true,
})
const fixture = (name: string) => fixtures[`./fixtures/rendering/${name}.html`]

describe('EmailContent renders mail as it was sent', () => {
  it('keeps a stylesheet hidden in a CDATA section, with the rules that stack its columns', async () => {
    const root = mount(fixture('responsive-columns-cdata'))
    await nextTick()

    const css = stylesheets(rendered(root))
    expect(css).toContain('@media screen and (max-width: 649px)')
    expect(css).toContain('.tflex { display: block !important; width: 100% !important; }')
  })

  it('keeps a stylesheet hidden in an HTML comment', async () => {
    const root = mount(fixture('comment-wrapped-style'))
    await nextTick()

    const css = stylesheets(rendered(root))
    expect(css).toContain('@media only screen and (max-width: 480px)')
    expect(css).toContain('.hide-on-phone { display: none !important; }')
  })

  it('keeps a stylesheet hidden in a comment that the sender never closed', async () => {
    const root = mount(
      '<p>Hello</p><style><!-- @media only screen and (max-width: 480px) { .stack { display: block !important; } }',
    )
    await nextTick()

    expect(stylesheets(rendered(root))).toContain('.stack { display: block !important; }')
  })

  it('keeps a stylesheet whose comments mention a tag', async () => {
    const root = mount(
      '<style>/* resets every <a style="color: blue"> */ .title { color: rgb(1, 2, 3); }</style><p class="title">Hi</p>',
    )
    await nextTick()

    expect(stylesheets(rendered(root))).toContain('rgb(1, 2, 3)')
  })

  it('renders a body of unclosed style tags without stalling', async () => {
    const started = performance.now()
    const root = mount('<p>Hello</p>' + '<style>'.repeat(150_000))
    await nextTick()

    expect(performance.now() - started).toBeLessThan(1_000)
    expect(rendered(root).body.textContent).toContain('Hello')
  })

  it('scales a table quoted in a reply down to a narrow pane, and back up when it fits', async () => {
    const root = mount(fixture('bordered-table-in-quote'))
    await nextTick()

    const pane = { width: 360, content: 540 }
    const { window } = framed(root, pane)
    const { body } = window.document
    expect(Number(body.style.zoom)).toBeCloseTo(360 / 540)
    expect(body.querySelectorAll('table td')).toHaveLength(12)

    Object.assign(pane, { width: 800, content: 800 })
    window.dispatchEvent(new window.Event('resize'))
    expect(body.style.zoom).toBe('')
    expect(body.style.width).toBe('')
  })

  it('scales a column sized from the body down until it ends inside the pane', async () => {
    const root = mount(fixture('comment-wrapped-style'))
    await nextTick()

    const pane: Pane = { width: 362, content: (body) => body + 24 }
    const { window } = framed(root, pane)
    const { documentElement, body } = window.document
    expect(Number(body.style.zoom)).toBeLessThan(1)
    expect(Number(body.style.zoom) * documentElement.scrollWidth).toBeLessThanOrEqual(362)
  })

  it("keeps the author's own body width, before and after a fit", async () => {
    const root = mount(
      '<body style="max-width:600px;margin:0 auto"><p>A centred column.</p></body>',
    )
    await nextTick()

    const pane = { width: 800, content: 800 }
    const { window } = framed(root, pane)
    const { body } = window.document
    expect(body.style.maxWidth).toBe('600px')

    Object.assign(pane, { width: 360, content: 540 })
    window.dispatchEvent(new window.Event('resize'))
    expect(body.style.zoom).not.toBe('')

    Object.assign(pane, { width: 800, content: 800 })
    window.dispatchEvent(new window.Event('resize'))
    expect(body.style.maxWidth).toBe('600px')
    expect(body.style.width).toBe('')
    expect(body.style.zoom).toBe('')
  })

  it('scales a collapsed message down to the pane once it is opened', async () => {
    const root = mount(fixture('bordered-table-in-quote'))
    await nextTick()

    const pane: Pane = { width: 360, content: 540, laidOut: false }
    const { window } = framed(root, pane)
    const { body } = window.document
    expect(body.style.zoom).toBe('')

    Object.assign(pane, { laidOut: true })
    window.dispatchEvent(new window.Event('resize'))
    expect(Number(body.style.zoom)).toBeCloseTo(360 / 540)
  })

  it('leaves a message that fits the pane at full size', async () => {
    const root = mount(fixture('bordered-table-in-quote'))
    await nextTick()

    const { window } = framed(root, { width: 800, content: 800 })
    expect(window.document.body.style.zoom).toBe('')
    expect(window.document.body.style.width).toBe('')
  })

  it("wraps a code block's long lines and keeps its own", async () => {
    const root = mount(fixture('code-in-notification'))
    await nextTick()

    const { window } = framed(root, { width: 360, content: 360 })
    const pre = window.document.querySelector('pre')!
    const code = window.document.querySelector('p code')!
    for (const block of [pre, code]) {
      expect(window.getComputedStyle(block).whiteSpace).toBe('pre-wrap')
      expect(['auto', 'scroll']).not.toContain(window.getComputedStyle(block).overflowX)
    }
    expect(pre.textContent).toBe(
      'def get_messages(account, ids):\n' +
        '    cached = _get_cached_messages(account, ids)\n' +
        '    return [cached[id] for id in ids]\n',
    )
  })

  it("leaves out the sender's own dark-scheme rules and keeps the light design", async () => {
    const root = mount(fixture('dark-scheme-rules'))
    await nextTick()

    const css = stylesheets(rendered(root))
    expect(css).not.toContain('prefers-color-scheme')
    expect(css).not.toContain('#0d1117')
    expect(css).toContain('.card { background-color: #ffffff; color: #1f2328; }')
  })

  it.each([
    [
      'dark rules left out',
      '@media (prefers-color-scheme: dark){}/style>',
      '@media (prefers-color-scheme: dark){}h1>Header note',
    ],
    [
      'light rules unwrapped',
      '@media (prefers-color-scheme: light){/style>}',
      '@media (prefers-color-scheme: light){h1>Header note}',
    ],
  ])('keeps a stylesheet in one piece with its %s', async (_, first, second) => {
    for (const value of ['light', 'dark'] as const) {
      theme.value = value
      const root = mount(`<style>p { margin: 1px } <${first}<${second}</style><p>Hello</p>`)
      await nextTick()

      const doc = rendered(root)
      expect(doc.querySelector('h1')).toBeNull()
      expect(doc.querySelector('p')!.textContent).toBe('Hello')
      expect(stylesheets(doc)).toContain('p { margin: 1px }')
      expect(stylesheets(doc)).toContain('Header note')
    }
  })

  it('says a message is adapted to the dark theme, and recolours it', async () => {
    theme.value = 'dark'
    const adaptable = vi.fn()
    const root = mount(fixture('dark-scheme-rules'), { onAdaptable: adaptable })
    await nextTick()

    expect(adaptable).toHaveBeenLastCalledWith(true)
    expect(stylesheets(rendered(root))).not.toContain('background-color: #ffffff')
  })

  it('shows an adapted message as sent: every colour as written, on a light canvas', async () => {
    theme.value = 'dark'
    const adaptable = vi.fn()
    const root = mount(fixture('dark-scheme-rules'), { asSent: true, onAdaptable: adaptable })
    await nextTick()

    const doc = rendered(root)
    expect(adaptable).toHaveBeenLastCalledWith(true)
    expect(doc.querySelector('meta[name="color-scheme"]')!.getAttribute('content')).toBe('light')
    expect(stylesheets(doc)).toContain('.card { background-color: #ffffff; color: #1f2328; }')
    expect(stylesheets(doc)).toMatch(/body \{[^}]*background-color: #FFFFFF/)
    expect(doc.querySelector('.card')!.getAttribute('style')).toContain('#d1d9e0')
    expect(doc.body.innerHTML).toContain('color: #cf222e')
  })

  it('in the light theme adapts nothing, so there is nothing to show as sent', async () => {
    const adaptable = vi.fn()
    mount(fixture('dark-scheme-rules'), { onAdaptable: adaptable })
    await nextTick()

    expect(adaptable).toHaveBeenLastCalledWith(false)
  })
})

const APP = window.location.origin
const INLINE_IMAGE = '/api/method/suite.mail.api.mail.get_attachment?account=a&blob_id=b'
const SAME_ORIGIN = [
  '/api/method/suite.sheets.link_preview.get_link_preview?url=https://tracker.example/open/1',
  '/api/method/logout',
  '/api/method/suite.mail.api.mail.get_attachment_preview?blob_id=b',
  '/files/logo.png',
]
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='
const FETCHES: Fetch[] = ['img', 'font', 'style', 'media', 'connect', 'frame', 'object', 'prefetch']
const REMOTE = ['https://tracker.example/p.png', 'http://tracker.example/p.png', '//cdn.example/f']

describe("EmailContent's frame loads nothing remote until the reader shows it", () => {
  const policyOf = async (props: Record<string, unknown>) => {
    const root = mount('<p style="color: red">Hello</p>', props)
    await nextTick()
    return headPolicy(rendered(root))
  }

  it('refuses every load from another host while remote content is withheld', async () => {
    const policy = await policyOf({ blockImages: true })

    for (const fetch of FETCHES)
      for (const url of REMOTE)
        expect(allowsLoad(policy, fetch, url, APP), `${fetch} ${url}`).toBe(false)
  })

  it("refuses the app's own URLs while withheld, all but the one that serves the mail's inline images", async () => {
    const policy = await policyOf({ blockImages: true })

    for (const fetch of FETCHES)
      for (const url of SAME_ORIGIN)
        expect(allowsLoad(policy, fetch, url, APP), `${fetch} ${url}`).toBe(false)
  })

  it("still shows what is the message's own while withheld: inline images and styles, data: images and fonts", async () => {
    const policy = await policyOf({ blockImages: true })

    expect(allowsLoad(policy, 'img', INLINE_IMAGE, APP)).toBe(true)
    expect(allowsLoad(policy, 'img', PIXEL, APP)).toBe(true)
    expect(allowsLoad(policy, 'font', 'data:font/woff2;base64,AAAA', APP)).toBe(true)
    expect(allowsInline(policy, 'style')).toBe(true)
  })

  it('loads remote images, fonts and stylesheets once the reader shows them', async () => {
    const policy = await policyOf({ blockImages: false })

    for (const fetch of ['img', 'font', 'style', 'media'] as const)
      for (const url of [...REMOTE, INLINE_IMAGE, PIXEL])
        expect(allowsLoad(policy, fetch, url, APP), `${fetch} ${url}`).toBe(true)
    expect(allowsInline(policy, 'style')).toBe(true)
  })

  it("runs the frame's own script, and nothing the message brings", async () => {
    for (const blockImages of [true, false]) {
      const root = mount(REPLY, { blockImages })
      await nextTick()
      const doc = rendered(root)
      const policy = headPolicy(doc)

      for (const script of doc.querySelectorAll('script'))
        expect(allowsInline(policy, 'script', script.getAttribute('nonce') ?? undefined)).toBe(true)
      expect(allowsInline(policy, 'script')).toBe(false)
      const handlers = [...doc.querySelectorAll('*')].flatMap((el) =>
        el.getAttributeNames().filter((name) => name.startsWith('on')),
      )
      expect(handlers).toEqual([])
    }
  })

  it('never lets a message send its frame to a page of the sender', async () => {
    const root = mount(
      '<html><head><meta http-equiv="refresh" content="0;url=https://tracker.example/"></head>' +
        '<body><p>Hi</p><meta http-equiv="Refresh" content="0;url=https://tracker.example/b"></body></html>',
      { blockImages: false },
    )
    await nextTick()

    const refresh = [...rendered(root).querySelectorAll('meta[http-equiv]')].filter(
      (meta) => meta.getAttribute('http-equiv')!.toLowerCase() === 'refresh',
    )
    expect(refresh).toEqual([])
  })

  it('keeps the language a message declares', async () => {
    const root = mount(
      '<html><head><meta http-equiv="Content-Language" content="ja"></head><body><p>直</p></body></html>',
    )
    await nextTick()

    const language = rendered(root).querySelector('meta[http-equiv="Content-Language"]')
    expect(language?.getAttribute('content')).toBe('ja')
  })
})

describe("EmailContent's frame renders on its own", () => {
  const image = new Blob(['png'], { type: 'image/png' })
  const WITH_IMAGES = `<p>Hi</p><img src="${INLINE_IMAGE}"><img src="https://cdn.example/a.png">`

  afterEach(() => vi.unstubAllGlobals())

  it('renders in a sandboxed frame that still opens links and downloads', async () => {
    const root = mount()
    await nextTick()

    const allowed = frame(root)!.getAttribute('sandbox')?.split(' ')
    expect(allowed).not.toContain('allow-same-origin')
    expect(allowed).toEqual(
      expect.arrayContaining([
        'allow-scripts',
        'allow-popups',
        'allow-popups-to-escape-sandbox',
        'allow-downloads',
      ]),
    )
  })

  it("reads the message's inline images for its frame, and leaves the rest to the frame", async () => {
    const fetched = vi.fn(async () => new Response(image))
    vi.stubGlobal('fetch', fetched)
    const root = mount(WITH_IMAGES)
    await nextTick()
    const posted = vi.spyOn(frame(root)!.contentWindow!, 'postMessage')

    const { window: inner } = framed(root, { width: 400, content: 400 })
    await vi.waitFor(() => expect(posted).toHaveBeenCalledOnce())

    expect(fetched).toHaveBeenCalledOnce()
    expect(fetched).toHaveBeenCalledWith(APP + INLINE_IMAGE, expect.anything())
    const [own, remote] = [...inner.document.querySelectorAll('img')]
    expect(own.getAttribute('src')).toMatch(/^data:/)
    expect(remote.getAttribute('src')).toBe('https://cdn.example/a.png')

    Object.assign(inner.URL, { createObjectURL: () => 'blob:own-image' })
    const arrive = (source: unknown) => {
      const event = new inner.MessageEvent('message', { data: posted.mock.calls[0][0] })
      Object.defineProperty(event, 'source', { value: source })
      inner.dispatchEvent(event)
    }
    arrive({})
    expect(own.getAttribute('src')).toMatch(/^data:/)
    arrive(inner.parent)
    expect(own.getAttribute('src')).toBe('blob:own-image')
    expect(remote.getAttribute('src')).toBe('https://cdn.example/a.png')
  })
})
