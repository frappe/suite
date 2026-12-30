import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { StageRanking, type StageStanding } from '../media/stageRanking'
import { StageSeats } from './stageSeats'

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }))
afterEach(() => vi.useRealTimers())

function call(people: string, room: number, cameraOff = '') {
  let standings: StageStanding[] = []
  const ranking = new StageRanking((next) => (standings = next))
  const seats = new StageSeats()
  const cameras = new Map([...people].map((id) => [id, !cameraOff.includes(id)]))
  const hands: Record<string, string> = {}
  let pins: string[] = []
  const show = () => {
    const count = standings.length - pins.length
    const capacity = count <= room ? count : room - 1
    const { seated, hidden } = seats.arrange(standings, capacity, pins)
    return seated.join('') + (hidden.length ? `+${hidden.length}` : '')
  }
  const sync = () => {
    ranking.inventory(
      [...cameras].map(([id, video]) => ({ id, video })),
      hands,
    )
    return show()
  }
  const hear = (id: string, ms: number) => {
    for (let elapsed = 0; elapsed <= ms + 1250; elapsed += 250) {
      ranking.hear(elapsed <= ms ? [id] : [])
      show()
      vi.advanceTimersByTime(250)
    }
    return show()
  }
  sync()
  show()
  return {
    show,
    hear,
    speak: (ids: string) => [...ids].map((id) => hear(id, 1500)).at(-1),
    camera: (id: string, on: boolean) => (cameras.set(id, on), sync()),
    leave: (id: string) => (cameras.delete(id), sync()),
    hand: (id: string, at?: string) => {
      if (at) hands[id] = at
      else delete hands[id]
      return sync()
    },
    pin: (...ids: string[]) => ((pins = ids), show()),
    resize: (next: number) => ((room = next), show()),
  }
}

it('gives a hidden speaker the seat of whoever has been quiet longest and moves no one else', () => {
  const stage = call('abcdefgh', 5)
  expect(stage.show()).toBe('abcd+4')
  expect(stage.speak('a')).toBe('abcd+4')
  expect(stage.speak('h')).toBe('abch+4')
  expect(stage.speak('g')).toBe('abgh+4')
  expect(stage.speak('f')).toBe('afgh+4')
  expect(stage.speak('e')).toBe('efgh+4')
})

it('never moves anyone because time passes in silence', () => {
  const stage = call('abcdefgh', 5)
  expect(stage.speak('hgfe')).toBe('efgh+4')
  vi.advanceTimersByTime(10 * 60_000)
  expect(stage.show()).toBe('efgh+4')
})

it('ignores short sounds, even when they repeat', () => {
  const stage = call('abcdefgh', 5)
  expect(stage.hear('h', 250)).toBe('abcd+4')
  expect(stage.hear('h', 500)).toBe('abcd+4')
  expect(stage.hear('h', 500)).toBe('abcd+4')
  expect(stage.hear('h', 1000)).toBe('abch+4')
})

it('keeps one order through departures, pins and changes in room', () => {
  const small = call('abcde', 15)
  small.speak('edcba')
  expect(small.leave('e')).toBe('abcd')
  expect(small.pin('b')).toBe('acd')
  expect(small.pin()).toBe('abcd')
  expect(small.leave('b')).toBe('adc')

  const large = call('abcdefghijkl', 8)
  expect(large.speak('lkj')).toBe('abcdjkl+5')
  expect(large.resize(5)).toBe('ajkl+8')
  expect(large.resize(8)).toBe('abcdjkl+5')
  expect(large.leave('b')).toBe('aecdjkl+4')
})

it('lets a raised hand in once and lowers it without losing the seat', () => {
  const stage = call('abcdefgh', 3)
  expect(stage.hand('g', '2026-10-01T10:00:00Z')).toBe('ga+6')
  expect(stage.hand('h', '2026-10-01T10:00:01Z')).toBe('gh+6')
  expect(stage.hand('f', '2026-10-01T10:00:02Z')).toBe('gh+6')
  expect(stage.hand('g')).toBe('hf+6')
  expect(stage.hand('h')).toBe('fh+6')
  expect(stage.speak('a')).toBe('fa+6')
})

it('shows raised hands first, earliest leading, and returns everyone when they are lowered', () => {
  const stage = call('abcdefgh', 6)
  expect(stage.hand('d', '2026-10-01T10:00:00Z')).toBe('dabce+3')
  expect(stage.hand('h', '2026-10-01T10:00:01Z')).toBe('dhabc+3')
  expect(stage.hand('b', '2026-10-01T10:00:02Z')).toBe('dhbac+3')
  expect(stage.speak('a')).toBe('dhbac+3')
  expect(stage.hand('d')).toBe('hbacd+3')
  expect(stage.hand('b')).toBe('habcd+3')
  expect(stage.hand('h')).toBe('abcdh+3')
})

it('does not hand a seat back and forth between a speaker and a raised hand', () => {
  const stage = call('abcd', 2)
  expect(stage.hand('b', '2026-10-01T10:00:00Z')).toBe('b+3')
  expect(stage.speak('c')).toBe('c+3')
  vi.advanceTimersByTime(60_000)
  expect(stage.show()).toBe('c+3')
})

it('never lets one speaker push out another', () => {
  let standings: StageStanding[] = []
  const ranking = new StageRanking((next) => (standings = next))
  const seats = new StageSeats()
  ranking.inventory(
    ['a', 'b', 'c'].map((id) => ({ id, video: true })),
    {},
  )
  const seated = () => seats.arrange(standings, 1, []).seated
  expect(seated()).toEqual(['a'])
  for (let tick = 0; tick < 8; tick++) {
    ranking.hear(['b', 'c'])
    vi.advanceTimersByTime(250)
  }
  expect(seated()).toEqual(['b'])
  expect(seated()).toEqual(['b'])
})

it('keeps the seat of someone who turns their camera off until a camera needs it', () => {
  const stage = call('abcdefgh', 5, 'h')
  expect(stage.camera('b', false)).toBe('abcd+4')
  expect(stage.camera('h', true)).toBe('ahcd+4')
  expect(stage.camera('b', true)).toBe('ahcd+4')
})

it('protects a camera-off person who spoke recently from a new camera', () => {
  const stage = call('abcdefgh', 5, 'bgh')
  expect(stage.show()).toBe('acde+4')
  expect(stage.speak('b')).toBe('acdb+4')
  expect(stage.camera('h', true)).toBe('acdb+4')
  vi.advanceTimersByTime(121_000)
  expect(stage.show()).toBe('acdb+4')
  expect(stage.camera('g', true)).toBe('acdg+4')
})

it('brings back whoever stepped out last, not people squeezed out long ago', () => {
  const stage = call('abcdefgh', 15)
  expect(stage.resize(5)).toBe('abcd+4')
  expect(stage.hand('h', '2026-10-01T10:00:00Z')).toBe('habc+4')
  expect(stage.hand('g', '2026-10-01T10:00:01Z')).toBe('hgab+4')
  expect(stage.hand('g')).toBe('habg+4')
  expect(stage.hand('h')).toBe('abgh+4')
  expect(stage.resize(3)).toBe('ab+6')
  expect(stage.resize(5)).toBe('abgh+4')
  expect(stage.leave('b')).toBe('acgh+3')
})

it('brings back the right person when room briefly grows before shrinking again', () => {
  const stage = call('abcdefg', 15)
  expect(stage.resize(5)).toBe('abcd+3')
  expect(stage.speak('g')).toBe('abcg+3')
  stage.hand('f', '2026-10-01T10:00:00Z')
  expect(stage.hand('f')).toBe('abfg+3')
  expect(stage.resize(4)).toBe('abg+4')
  stage.resize(6)
  expect(stage.resize(4)).toBe('abg+4')
  expect(stage.resize(5)).toBe('abfg+3')
})

it('keeps someone just unpinned when room shrinks', () => {
  const stage = call('abcdefg', 5)
  expect(stage.pin('b')).toBe('acde+2')
  expect(stage.pin()).toBe('abcd+3')
  expect(stage.resize(3)).toBe('ab+5')
})

it('fills a free tile by arrival once everyone has been quiet for two minutes', () => {
  const stage = call('abcde', 3)
  expect(stage.speak('eab')).toBe('ab+3')
  vi.advanceTimersByTime(121_000)
  expect(stage.leave('a')).toBe('cb+2')
})

it('ignores old speech between hands raised at the same time', () => {
  const stage = call('abc', 5)
  stage.speak('b')
  vi.advanceTimersByTime(121_000)
  for (const id of 'ab') stage.hand(id, '2026-10-01T10:00:00Z')
  expect(stage.resize(2)).toBe('a+2')
})
