import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive } from 'vue'

import { pageLengthFor, usePaginatedThreads } from '@/apps/mail/composables/usePaginatedThreads'
import type { Thread } from '@/apps/mail/types'
import { draftInList, forgetDraftInList, showDraftInList } from '@/apps/mail/utils/draftsInList'

const listOnServer = () => {
  const pending: (() => void)[] = []
  const rows: Thread[] = []
  const query = reactive({
    isFetching: false,
    isFetchingNext: false,
    hasNext: false,
    reads: 0,
    rows,
    refetch: () => {
      query.reads += 1
      query.isFetching = true
      return new Promise<void>((resolve) => pending.push(resolve))
    },
    nextReads: 0,
    fetchNext: async () => {
      query.nextReads += 1
    },
  })
  const answer = async (rows: Thread[] = query.rows) => {
    query.rows = rows
    query.isFetching = false
    pending.splice(0).forEach((resolve) => resolve())
    await nextTick()
    await Promise.resolve()
  }
  return { query, answer }
}

const settle = () => new Promise((resolve) => setTimeout(resolve))

const mountList = (
  server: ReturnType<typeof listOnServer>,
  { open, onEdgeThread = () => {} }: { open?: string; onEdgeThread?: (id: string) => void } = {},
) => {
  let list!: ReturnType<typeof usePaginatedThreads>
  const app = createApp(
    defineComponent({
      setup() {
        list = usePaginatedThreads({
          query: () => fromPartial(server.query),
          rows: () => server.query.rows,
          openThreadID: () => open,
          onEdgeThread,
        })
        return () => h('div', { ref: 'mailList' })
      },
    }),
  )
  const root = document.createElement('div')
  app.mount(root)
  return { list, element: root.querySelector<HTMLElement>('div')!, unmount: () => app.unmount() }
}

const row = (messages: string[]) =>
  fromPartial<Thread>({
    id: messages.at(-1)!,
    thread_id: 't1',
    account: 'acc',
    messages: messages.map((id) => ({ id })),
  })

afterEach(() => forgetDraftInList('acc', 't1'))

describe('usePaginatedThreads reads the list again', () => {
  it('reads it once more after the read under way, when asked to refresh meanwhile', async () => {
    const server = listOnServer()
    const { list, unmount } = mountList(server)
    list.refresh()
    expect(server.query.reads).toBe(1)

    list.refresh()
    list.refresh()
    expect(server.query.reads).toBe(1)

    await server.answer()
    expect(server.query.reads).toBe(2)

    await server.answer()
    expect(server.query.reads).toBe(2)
    unmount()
  })

  it('settles a refresh asked meanwhile only once the read owed to it is in', async () => {
    const server = listOnServer()
    const { list, unmount } = mountList(server)
    list.refresh()
    let settled = false
    void list.refresh().then(() => (settled = true))

    await server.answer()
    await settle()
    expect(settled).toBe(false)

    await server.answer()
    await settle()
    expect(settled).toBe(true)
    unmount()
  })

  it('drops the Draft badge of a draft its rows came back without, as when it was sent elsewhere', async () => {
    const server = listOnServer()
    const { list, unmount } = mountList(server)
    showDraftInList('acc', 't1', 'd1', '<p>Hello</p>')

    void list.refetch()
    await server.answer([row(['m1'])])

    expect(draftInList('acc', row(['m1']))).toBeUndefined()
    unmount()
  })
})

describe('usePaginatedThreads at the end of what is loaded', () => {
  it('opens the next thread once the window on its way lands, when Next is asked for meanwhile', async () => {
    const server = listOnServer()
    const thread = (id: string) => fromPartial<Thread>({ thread_id: id, messages: [] })
    server.query.rows = [thread('t1'), thread('t2')]
    server.query.hasNext = true
    let land!: () => void
    server.query.fetchNext = () => {
      server.query.isFetching = true
      return new Promise<void>((resolve) => {
        land = () => {
          server.query.rows = [...server.query.rows, thread('t3')]
          server.query.isFetching = false
          resolve()
        }
      })
    }
    const opened: string[] = []
    const { list, unmount } = mountList(server, {
      open: 't2',
      onEdgeThread: (id) => opened.push(id),
    })
    await nextTick()

    const next = list.loadMoreThenOpenEdge(1, 'open')
    await nextTick()
    land()
    await next

    expect(opened).toEqual(['t3'])
    unmount()
  })
})

describe('the rows a window holds', () => {
  it('fill a short view with the fewest a list asks for', () => {
    expect(pageLengthFor(300)).toBe(25)
  })

  it('fill a view though stacks fold three conversations into a row', () => {
    expect(pageLengthFor(720)).toBe(75)
  })

  it('never ask for more than the server gives in one window', () => {
    expect(pageLengthFor(1440)).toBe(100)
  })
})

describe('usePaginatedThreads as the reader scrolls', () => {
  const scrollTo = (element: HTMLElement, top: number) => {
    Object.defineProperties(element, {
      clientHeight: { value: 600, configurable: true },
      scrollHeight: { value: 6000, configurable: true },
      scrollTop: { value: top, configurable: true },
    })
    element.dispatchEvent(new Event('scroll'))
  }

  it('asks for the next window while four views of rows are still below', async () => {
    const server = listOnServer()
    server.query.hasNext = true
    const { element, unmount } = mountList(server)
    await nextTick()

    scrollTo(element, 3100)

    expect(server.query.nextReads).toBe(1)
    unmount()
  })

  it('asks for nothing while more is below, nor past the last window', async () => {
    const server = listOnServer()
    server.query.hasNext = true
    const { element, unmount } = mountList(server)
    await nextTick()

    scrollTo(element, 2900)
    expect(server.query.nextReads).toBe(0)

    server.query.hasNext = false
    scrollTo(element, 5400)
    expect(server.query.nextReads).toBe(0)
    unmount()
  })
})

describe('usePaginatedThreads when the list moved under it', () => {
  it('reads the list again once the next window can no longer start where it was', async () => {
    const server = listOnServer()
    server.query.hasNext = true
    server.query.fetchNext = () =>
      Promise.reject(Object.assign(new Error('moved'), { type: 'ListMoved' }))
    const { element, unmount } = mountList(server)
    await nextTick()

    Object.defineProperties(element, {
      clientHeight: { value: 600, configurable: true },
      scrollHeight: { value: 6000, configurable: true },
      scrollTop: { value: 5400, configurable: true },
    })
    element.dispatchEvent(new Event('scroll'))
    await settle()

    expect(server.query.reads).toBe(1)
    unmount()
  })

  it('leaves any other refusal to the list', async () => {
    const server = listOnServer()
    server.query.hasNext = true
    server.query.fetchNext = () =>
      Promise.reject(Object.assign(new Error('down'), { type: 'ServerError' }))
    const { element, unmount } = mountList(server)
    await nextTick()

    Object.defineProperties(element, {
      clientHeight: { value: 600, configurable: true },
      scrollHeight: { value: 6000, configurable: true },
      scrollTop: { value: 5400, configurable: true },
    })
    element.dispatchEvent(new Event('scroll'))
    await settle()

    expect(server.query.reads).toBe(0)
    unmount()
  })
})

describe('usePaginatedThreads with a list shorter than its view', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('asks for the window after the one that just landed, while the end of the list is still in view', async () => {
    let inView!: (entries: Partial<IntersectionObserverEntry>[]) => void
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof inView) {
          inView = callback
        }
        observe() {}
        disconnect() {}
      },
    )
    const server = listOnServer()
    const thread = (id: string) => fromPartial<Thread>({ thread_id: id, message_count: 1 })
    server.query.rows = [thread('t1')]
    server.query.hasNext = true
    let windows = 0
    let land!: () => void
    server.query.fetchNext = () => {
      windows += 1
      server.query.isFetching = true
      return new Promise<void>((resolve) => {
        land = () => {
          server.query.rows = [...server.query.rows, thread(`w${windows}`)]
          server.query.isFetching = false
          list.topUpIfShort()
          resolve()
        }
      })
    }
    let list!: ReturnType<typeof usePaginatedThreads>
    const app = createApp(
      defineComponent({
        setup() {
          list = usePaginatedThreads({
            query: () => fromPartial(server.query),
            rows: () => server.query.rows,
            openThreadID: () => undefined,
            onEdgeThread: () => {},
          })
          return () => h('div', { ref: 'mailList' }, [h('div', { ref: 'loadMoreSentinel' })])
        },
      }),
    )
    const host = document.createElement('div')
    document.body.append(host)
    app.mount(host)
    await nextTick()
    const box = fromPartial<DOMRect>({ top: 0, bottom: 100 })
    host.querySelectorAll('div').forEach((el) => (el.getBoundingClientRect = () => box))

    inView([{ isIntersecting: true }])
    expect(windows).toBe(1)
    land()
    await settle()

    expect(windows).toBe(2)
    app.unmount()
    host.remove()
  })
})
