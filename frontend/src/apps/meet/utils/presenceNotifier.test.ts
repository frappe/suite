import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createPresenceNotifier } from './presenceNotifier'

const TOAST_LIFETIME_MS = 4000

interface ShownToast {
  id: string
  message: string
  description?: string
}

function setup(overrides: { participants?: number; enabled?: boolean; presenting?: boolean } = {}) {
  const state = { participants: 6, enabled: true, presenting: false, hovered: false, ...overrides }
  const toasts = new Map<string, ShownToast>()
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const close = (id: string) => {
    clearTimeout(timers.get(id))
    if (toasts.delete(id)) notifier.closed(id)
  }
  const ids: string[] = []
  const notifier = createPresenceNotifier({
    sink: {
      show: (toast) => {
        ids.push(toast.id)
        toasts.set(toast.id, toast)
        clearTimeout(timers.get(toast.id))
        if (!state.hovered) {
          timers.set(
            toast.id,
            setTimeout(() => close(toast.id), TOAST_LIFETIME_MS),
          )
        }
      },
      dismiss: close,
    },
    participantCount: () => state.participants,
    isEnabled: () => state.enabled,
    isPresenting: () => state.presenting,
  })
  const toastsOnScreen = () =>
    [...toasts.values()].map(({ message, description }) =>
      description ? `${message} | ${description}` : message,
    )
  return { notifier, state, ids, toastsOnScreen }
}

const person = (name: string) => ({ id: name.toLowerCase(), name })
const advance = (ms: number) => vi.advanceTimersByTime(ms)

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('join and leave notifications', () => {
  it('names a single person once the burst window closes', () => {
    const { notifier, toastsOnScreen } = setup()
    notifier.joined(person('Ann'))
    expect(toastsOnScreen()).toEqual([])
    advance(2000)
    expect(toastsOnScreen()).toEqual(['Ann joined the meeting'])
  })

  it('folds ten joins within two seconds into one toast that names the count', () => {
    const { notifier, ids, toastsOnScreen } = setup()
    for (const name of ['Ann', 'Ben', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal', 'Ivy', 'Jo']) {
      notifier.joined(person(name))
      advance(150)
    }
    advance(2000)
    expect(toastsOnScreen()).toEqual(['Ann and 9 others joined the meeting'])
    expect(new Set(ids).size).toBe(1)
  })

  it('puts joins and leaves from the same burst in one toast', () => {
    const { notifier, toastsOnScreen } = setup()
    notifier.joined(person('Ann'))
    notifier.joined(person('Ben'))
    notifier.left(person('Cy'))
    advance(2000)
    expect(toastsOnScreen()).toEqual(['Ann and Ben joined the meeting | Cy left the meeting'])
  })

  it('updates the visible toast in place when more people arrive', () => {
    const { notifier, ids, toastsOnScreen } = setup()
    notifier.joined(person('Ann'))
    advance(2000)
    notifier.joined(person('Ben'))
    advance(2000)
    expect(toastsOnScreen()).toEqual(['Ann and Ben joined the meeting'])
    expect(new Set(ids).size).toBe(1)
  })

  it('keeps one toast under steady churn and drops names older than ten seconds', () => {
    const { notifier, ids, toastsOnScreen } = setup()
    for (let i = 0; i < 20; i += 1) {
      notifier.joined(person(`P${i}`))
      advance(1000)
    }
    expect(new Set(ids).size).toBe(1)
    expect(toastsOnScreen()).toEqual(['P10 and 9 others joined the meeting'])
  })

  it('updates a toast that outlives its timer, and opens a new one once it closes', () => {
    const { notifier, state, ids, toastsOnScreen } = setup()
    state.hovered = true
    notifier.joined(person('Ann'))
    advance(30_000)
    state.hovered = false
    notifier.joined(person('Ben'))
    advance(2000)
    expect(toastsOnScreen()).toEqual(['Ben joined the meeting'])
    expect(new Set(ids).size).toBe(1)

    advance(4000)
    expect(toastsOnScreen()).toEqual([])
    notifier.joined(person('Cy'))
    advance(2000)
    expect(toastsOnScreen()).toEqual(['Cy joined the meeting'])
    expect(new Set(ids).size).toBe(2)
  })

  it('stays quiet in meetings with more than 15 people', () => {
    const { notifier, state, toastsOnScreen } = setup({ participants: 16 })
    notifier.joined(person('Ann'))
    notifier.left(person('Ben'))
    advance(2000)
    expect(toastsOnScreen()).toEqual([])

    state.participants = 15
    notifier.joined(person('Cy'))
    advance(2000)
    expect(toastsOnScreen()).toEqual(['Cy joined the meeting'])
  })

  it('removes the visible toast once the meeting grows past 15 people', () => {
    const { notifier, state, toastsOnScreen } = setup({ participants: 15 })
    notifier.joined(person('Ann'))
    advance(2000)
    state.participants = 16
    notifier.joined(person('Ben'))
    advance(2000)
    expect(toastsOnScreen()).toEqual([])
  })

  it('stays quiet while presenting or when turned off', () => {
    const presenting = setup({ presenting: true })
    presenting.notifier.joined(person('Ann'))
    advance(2000)
    expect(presenting.toastsOnScreen()).toEqual([])

    const off = setup({ enabled: false })
    off.notifier.left(person('Ann'))
    advance(2000)
    expect(off.toastsOnScreen()).toEqual([])
  })

  it('hides the visible toast when presenting starts or the setting is turned off', () => {
    const { notifier, state, toastsOnScreen } = setup()
    notifier.joined(person('Ann'))
    advance(2000)
    state.presenting = true
    notifier.sync()
    expect(toastsOnScreen()).toEqual([])

    state.presenting = false
    notifier.joined(person('Ben'))
    advance(2000)
    state.enabled = false
    notifier.sync()
    expect(toastsOnScreen()).toEqual([])
  })

  it('never shows a leave for someone who drops and rejoins within the burst', () => {
    const { notifier, ids } = setup()
    notifier.left(person('Ann'))
    advance(1000)
    notifier.joined(person('Ann'))
    advance(5000)
    expect(ids).toEqual([])
  })

  it('never shows a join for someone who joins and leaves within the burst', () => {
    const { notifier, ids } = setup()
    notifier.joined(person('Ann'))
    advance(500)
    notifier.left(person('Ann'))
    advance(5000)
    expect(ids).toEqual([])
  })

  it('takes back a shown leave when that person rejoins soon after', () => {
    const { notifier, toastsOnScreen } = setup()
    notifier.left(person('Ann'))
    notifier.left(person('Ben'))
    advance(2000)
    notifier.joined(person('Ann'))
    expect(toastsOnScreen()).toEqual(['Ben left the meeting'])
  })

  it('hides the toast when someone rejoins after the meeting grows past 15 people', () => {
    const { notifier, state, toastsOnScreen } = setup()
    notifier.left(person('Ann'))
    notifier.left(person('Ben'))
    advance(2000)
    state.participants = 16
    notifier.joined(person('Ann'))
    expect(toastsOnScreen()).toEqual([])
  })

  it('announces a rejoin after a longer absence', () => {
    const { notifier, toastsOnScreen } = setup()
    notifier.left(person('Ann'))
    advance(10_000)
    notifier.joined(person('Ann'))
    advance(2000)
    expect(toastsOnScreen()).toEqual(['Ann joined the meeting'])
  })
})
