import { describe, expect, it } from 'vitest'

import { createPresenceNotifier, type PresenceToast } from './presenceNotifier'

function setup(overrides: { participants?: number; enabled?: boolean; presenting?: boolean } = {}) {
  let time = 0
  const shown: PresenceToast[] = []
  const dismissed: string[] = []
  const state = { participants: 6, enabled: true, presenting: false, ...overrides }
  const notifier = createPresenceNotifier({
    sink: { show: (toast) => shown.push(toast), dismiss: (id) => dismissed.push(id) },
    participantCount: () => state.participants,
    isEnabled: () => state.enabled,
    isPresenting: () => state.presenting,
    now: () => time,
  })
  return {
    notifier,
    shown,
    dismissed,
    state,
    advance: (ms: number) => {
      time += ms
    },
    visible: () => {
      const latest = new Map<string, string>()
      for (const toast of shown) latest.set(toast.id, toast.message)
      for (const id of dismissed) latest.delete(id)
      return [...latest.values()]
    },
  }
}

const person = (name: string) => ({ id: name.toLowerCase(), name })

describe('join and leave notifications', () => {
  it('names a single person who joins or leaves', () => {
    const { notifier, visible, advance } = setup()
    notifier.joined(person('Ann'))
    advance(20_000)
    notifier.left(person('Ben'))
    expect(visible()).toEqual(['Ann joined the meeting', 'Ben left the meeting'])
  })

  it('folds a burst of joins into one toast', () => {
    const { notifier, visible, advance } = setup()
    notifier.joined(person('Ann'))
    advance(500)
    notifier.joined(person('Ben'))
    expect(visible()).toEqual(['Ann and Ben joined the meeting'])
    for (const name of ['Cy', 'Di', 'Ed', 'Flo']) {
      advance(1000)
      notifier.joined(person(name))
    }
    expect(visible()).toEqual(['Ann and 5 others joined the meeting'])
  })

  it('folds a burst of leaves into one toast', () => {
    const { notifier, visible } = setup()
    for (const name of ['Ann', 'Ben', 'Cy']) notifier.left(person(name))
    expect(visible()).toEqual(['Ann and 2 others left the meeting'])
  })

  it('starts a new toast once the burst is over', () => {
    const { notifier, visible, advance } = setup()
    notifier.joined(person('Ann'))
    advance(3000)
    notifier.joined(person('Ben'))
    expect(visible()).toEqual(['Ann joined the meeting', 'Ben joined the meeting'])
  })

  it('stays quiet in meetings with more than 15 people', () => {
    const { notifier, shown, state, advance } = setup({ participants: 16 })
    notifier.joined(person('Ann'))
    notifier.left(person('Ben'))
    expect(shown).toEqual([])

    state.participants = 15
    advance(20_000)
    notifier.joined(person('Cy'))
    expect(shown.map((t) => t.message)).toEqual(['Cy joined the meeting'])
  })

  it('stays quiet while presenting or when turned off', () => {
    const presenting = setup({ presenting: true })
    presenting.notifier.joined(person('Ann'))
    presenting.notifier.left(person('Ben'))
    expect(presenting.shown).toEqual([])

    const off = setup({ enabled: false })
    off.notifier.joined(person('Ann'))
    off.notifier.left(person('Ben'))
    expect(off.shown).toEqual([])
  })

  it('stays quiet when someone drops and quickly rejoins', () => {
    const { notifier, visible, advance } = setup()
    notifier.left(person('Ann'))
    advance(1000)
    notifier.joined(person('Ann'))
    expect(visible()).toEqual([])

    notifier.left(person('Ben'))
    notifier.left(person('Cy'))
    advance(1000)
    notifier.joined(person('Ben'))
    expect(visible()).toEqual(['Cy left the meeting'])
  })

  it('announces a rejoin after a longer absence', () => {
    const { notifier, visible, advance } = setup()
    notifier.left(person('Ann'))
    advance(10_000)
    notifier.joined(person('Ann'))
    expect(visible()).toContain('Ann joined the meeting')
  })
})
