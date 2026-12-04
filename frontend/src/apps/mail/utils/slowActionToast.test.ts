import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

type Shown = { id?: number; action?: { label: string; onClick: (event: MouseEvent) => void } }
const loading: { message: string; options: Shown }[] = []
const successes: string[] = []
vi.mock('frappe-ui', async (original) => ({
  ...(await original<typeof import('frappe-ui')>()),
  toast: {
    dismiss: vi.fn(),
    success: vi.fn((message: string) => successes.push(message)),
    error: vi.fn(),
    loading: vi.fn((message: string, options: Shown) => {
      loading.push({ message, options })
      return 1
    }),
  },
}))

const { raiseOptimisticToast } = await import('./index')
const { startRun } = await import('./runningActs')

// SAFETY: the toast's Undo reads only preventDefault from its event.
const click = (options: Shown) => options.action!.onClick({ preventDefault() {} } as MouseEvent)

describe('an action still running after a moment', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    loading.length = 0
    successes.length = 0
  })
  afterEach(() => vi.useRealTimers())

  it('says how far it is, and says done only once it is', async () => {
    const run = startRun()
    run.phase = 'running'
    run.total = 5367
    let land!: () => void
    const forward = new Promise<void>((resolve) => (land = resolve))

    raiseOptimisticToast(forward, { onClick: 'Moved to Trash' }, () => {})
    vi.advanceTimersByTime(1500)
    expect(loading.at(-1)?.message).toBe('Updating 0 of 5,367 messages…')

    run.done = 2000
    await nextTick()
    expect(loading.at(-1)?.message).toBe('Updating 2,000 of 5,367 messages…')

    successes.length = 0
    land()
    await forward
    await Promise.resolve()
    expect(successes).toEqual(['Moved to Trash'])
  })

  it('stops the action on Undo, and does not say done after', async () => {
    const run = startRun()
    run.phase = 'running'
    run.total = 300
    run.stop = vi.fn()
    const undo = vi.fn()
    let land!: () => void
    const forward = new Promise<void>((resolve) => (land = resolve))

    raiseOptimisticToast(forward, { onClick: 'Archived' }, undo)
    vi.advanceTimersByTime(1500)
    click(loading.at(-1)!.options)

    expect(run.stop).toHaveBeenCalled()
    expect(undo).toHaveBeenCalled()
    expect(loading.at(-1)?.options.action).toBeUndefined()

    successes.length = 0
    land()
    await forward
    await Promise.resolve()
    expect(successes).toEqual([])
  })
  it('opens on its progress at once when the rows say it is long', async () => {
    startRun('sending', 5367)
    let land!: () => void
    const forward = new Promise<void>((resolve) => (land = resolve))

    raiseOptimisticToast(forward, { onClick: 'Archived' }, () => {})
    vi.advanceTimersByTime(0)

    expect(successes).toEqual([])
    expect(loading.at(-1)?.message).toBe('Updating 0 of 5,367 messages…')
    land()
    await forward
    await Promise.resolve()
    expect(successes).toEqual(['Archived'])
  })

  it('shows how far an Undo is when its job starts just after its toast', async () => {
    const landed = Promise.resolve()
    // As undoOnClick does it: the Undo's request goes out a few promise steps after its toast.
    const back = landed.then(() =>
      landed
        .then(() => {})
        .then(() => {
          const run = startRun('undoing')
          run.total = 2503
          return new Promise<void>(() => {})
        }),
    )

    raiseOptimisticToast(back, { onClick: 'Moved back' }, undefined)
    for (let step = 0; step < 6; step++) await Promise.resolve()

    expect(loading.at(-1)?.message).toBe('Putting back 0 of 2,503 messages…')
  })
})
