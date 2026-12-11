import { describe, expect, it } from 'vitest'

import { createWheelSort, stepScroll, type StepAxis } from './wheel-step.js'

function axis(sizes: number[], first = 0): StepAxis {
  const starts = [0]
  for (const s of sizes) starts.push(starts[starts.length - 1]! + s)
  const frozen = starts[first]!
  return {
    first,
    last: sizes.length - 1,
    edge: (i) => starts[i]! - frozen,
    size: (i) => sizes[i]!,
  }
}

const rows = (n: number, h = 20) => Array.from({ length: n }, () => h)

describe('stepScroll: whole-row steps', () => {
  it('moves 4 rows from a row edge, down and back up', () => {
    const a = axis(rows(100))
    expect(stepScroll(a, 0, 4)).toBe(80)
    expect(stepScroll(a, 80, -4)).toBe(0)
  })

  it('from mid-row, the first step only lands on the nearest edge in its direction', () => {
    const a = axis(rows(100))
    expect(stepScroll(a, 90, 4)).toBe(100)
    expect(stepScroll(a, 90, -4)).toBe(80)
  })

  it('counts a tall row as one row', () => {
    const sizes = rows(100)
    sizes[2] = 60
    const a = axis(sizes)
    expect(stepScroll(a, 0, 4)).toBe(120)
    expect(stepScroll(a, 120, -4)).toBe(0)
    expect(stepScroll(a, 40, 1)).toBe(100)
  })

  it('skips hidden rows instead of counting them', () => {
    const sizes = rows(100)
    sizes[1] = 0
    sizes[2] = 0
    const a = axis(sizes)
    expect(stepScroll(a, 0, 4)).toBe(80)
    expect(stepScroll(a, 80, -4)).toBe(0)
  })

  it('stops at the first and last row', () => {
    const a = axis(rows(10))
    expect(stepScroll(a, 20, -4)).toBe(0)
    expect(stepScroll(a, 140, 4)).toBe(180)
  })

  it('treats a position a fraction of a pixel off an edge as on it', () => {
    const a = axis(rows(100))
    expect(stepScroll(a, 99.8, 4)).toBe(180)
    expect(stepScroll(a, 100.3, -4)).toBe(20)
  })

  it('steps under frozen rows, counted from the first unfrozen row', () => {
    const a = axis(rows(100), 3)
    expect(stepScroll(a, 0, 4)).toBe(80)
    expect(stepScroll(a, 40, -4)).toBe(0)
  })

  it('leaves an axis with no scrollable rows alone', () => {
    const a = axis(rows(3), 3)
    expect(stepScroll(a, 0, 4)).toBe(0)
  })
})

describe('createWheelSort: mouse notch vs trackpad', () => {
  const ev = (deltaY: number, timeStamp: number, deltaMode = 0, deltaX = 0) => ({
    deltaMode,
    deltaX,
    deltaY,
    timeStamp,
  })

  it('counts a line-mode event as a notch', () => {
    const sort = createWheelSort()
    expect(sort(ev(3, 0, 1))).toBe('notch')
    expect(sort(ev(-1, 10, 1))).toBe('notch')
  })

  it('counts a lone big pixel delta as a notch, including Windows scaling fractions', () => {
    const sort = createWheelSort()
    expect(sort(ev(100, 1000))).toBe('notch')
    expect(sort(ev(125, 2000))).toBe('notch')
    expect(sort(ev(251.28, 3000))).toBe('notch')
    expect(sort(ev(-150, 4000))).toBe('notch')
  })

  it('counts small deltas as trackpad', () => {
    const sort = createWheelSort()
    expect(sort(ev(13, 0))).toBe('free')
    expect(sort(ev(49.9, 16))).toBe('free')
    expect(sort(ev(0, 32, 0, -20))).toBe('free')
  })

  it('keeps a big delta inside a trackpad stream free, and a later lone one a notch', () => {
    const sort = createWheelSort()
    for (let i = 0; i < 10; i++) expect(sort(ev(13, i * 16))).toBe('free')
    expect(sort(ev(120, 160 + 100))).toBe('free')
    expect(sort(ev(120, 260 + 301))).toBe('notch')
  })

  it('keeps a long fast trackpad flick free while its events keep coming', () => {
    const sort = createWheelSort()
    expect(sort(ev(10, 0))).toBe('free')
    for (let i = 1; i <= 40; i++) expect(sort(ev(180, i * 16))).toBe('free')
  })

  it('looks at the horizontal delta too', () => {
    const sort = createWheelSort()
    expect(sort(ev(0, 0, 0, 100))).toBe('notch')
  })
})
