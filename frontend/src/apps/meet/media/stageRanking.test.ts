import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { StageRanking, type StageStanding } from './stageRanking'

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }))
afterEach(() => vi.useRealTimers())

function listen() {
  let standings: StageStanding[] = []
  const ranking = new StageRanking((next) => (standings = next))
  ranking.inventory([{ id: 'a', video: true }], {})
  return (sounds: string) =>
    [...sounds]
      .map((sound) => {
        ranking.hear(sound === '#' ? ['a'] : [])
        vi.advanceTimersByTime(250)
        return standings[0].speaking ? 'S' : '.'
      })
      .join('')
}

it('counts speech across short pauses and keeps the speaker through them', () => {
  const hear = listen()
  expect(hear('##..#####')).toBe('........S')
  expect(hear('....')).toBe('SSS.')
})

it('recognises someone whose sentences have long pauses', () => {
  const hear = listen()
  expect(hear('####....####')).toContain('S')
})

it('never takes repeated short noises for speech', () => {
  const hear = listen()
  expect(hear('##.....'.repeat(20))).not.toContain('S')
})
