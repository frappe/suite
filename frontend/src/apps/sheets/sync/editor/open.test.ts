import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'

import type { PageHost } from '../session/page'
import type { FromWorker, ToWorker } from './messages'
import { openEditorSync, OpenRefused, type WorkerLink } from './open'

type Answer = Extract<FromWorker, { kind: 'notOpened' | 'failed' }>

const preparing: Answer = { kind: 'notOpened', state: 'preparing' }
const failed: Answer = { kind: 'notOpened', state: 'failed' }
const refused = (status: number | null): Answer => ({
  kind: 'failed',
  message: 'Could not open the spreadsheet',
  status,
  reason: null,
})

function waitingSheet(answers: Answer[]) {
  let heard: (message: FromWorker) => void = () => {}
  const opens: ToWorker[] = []
  const link: WorkerLink = {
    post(message) {
      if (message.kind !== 'open') return
      opens.push(message)
      const answer = answers.shift()
      if (answer) queueMicrotask(() => heard(answer))
    },
    listen: (listener) => (heard = listener),
    close: vi.fn(),
  }
  const host = fromPartial<PageHost>({ node: 'n1', user: 'me@x', close: vi.fn() })
  const open = () =>
    openEditorSync({
      host,
      link,
      stores: fromPartial({}),
      getSelection: () => null,
      newSheetOrder: 'mdy',
      startEngine: vi.fn(),
      keepWaiting: async () => true,
      prepareRestore: vi.fn(),
      retryMs: 0,
    })
  return { open, opens }
}

describe('opening a sheet that is being prepared', () => {
  it('keeps waiting when one ask fails on the way, and ends with what the server says', async () => {
    const { open, opens } = waitingSheet([
      preparing,
      refused(null),
      refused(502),
      preparing,
      failed,
    ])

    expect(await open()).toEqual({ state: 'failed' })
    expect(opens).toHaveLength(5)
  })

  it('stops when the sheet is no longer there for this user', async () => {
    for (const status of [403, 404]) {
      const { open } = waitingSheet([preparing, refused(status)])

      await expect(open()).rejects.toBeInstanceOf(OpenRefused)
    }
  })

  it('asks again when the first ask fails on the way, as a reload under load can', async () => {
    const { open, opens } = waitingSheet([refused(null), refused(503), preparing, failed])

    expect(await open()).toEqual({ state: 'failed' })
    expect(opens).toHaveLength(4)
  })

  it('gives up on the first ask after three failures, or at once when it is refused', async () => {
    const down = waitingSheet([refused(null), refused(null), refused(null), preparing])
    await expect(down.open()).rejects.toBeInstanceOf(OpenRefused)
    expect(down.opens).toHaveLength(3)

    for (const status of [400, 403, 404]) {
      const refusedAtOnce = waitingSheet([refused(status), preparing])
      await expect(refusedAtOnce.open()).rejects.toBeInstanceOf(OpenRefused)
      expect(refusedAtOnce.opens).toHaveLength(1)
    }
  })
})

it("tells the page a sheet the convert gave up on couldn't be moved, so it shows the notice", async () => {
  const { open } = waitingSheet([{ kind: 'notOpened', state: 'unmoved' }])

  expect(await open()).toEqual({ state: 'unmoved' })
})

it("tells the page a sheet is still on today's sync, so the page opens it there", async () => {
  const { open } = waitingSheet([{ kind: 'notOpened', state: 'old' }])

  expect(await open()).toEqual({ state: 'old' })
})
