import { expect, it, vi } from 'vitest'

import { StageRanking, type StageStanding } from './stageRanking'

it('counts a second of speech across short pauses and keeps the speaker through them', () => {
  vi.useFakeTimers({ now: 1_000_000 })
  let standings: StageStanding[] = []
  const ranking = new StageRanking((next) => (standings = next))
  const tick = (heard: boolean) => {
    ranking.hear(heard ? ['a'] : [])
    vi.advanceTimersByTime(250)
    return standings[0].speaking
  }
  try {
    ranking.inventory([{ id: 'a', video: true }], {})
    expect([true, true, false, false, true, true].map(tick)).not.toContain(true)
    expect(tick(true)).toBe(true)
    expect([false, false, false].map(tick)).toEqual([true, true, true])
    expect(tick(false)).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})
