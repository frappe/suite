import { beforeEach, describe, expect, it, vi } from 'vitest'

const KEY = 'sheets:recent-colours'

async function freshModule() {
  vi.resetModules()
  return import('./recentColours')
}

beforeEach(() => {
  localStorage.clear()
})

describe('recent colours', () => {
  it('keeps the newest first, with no repeats', async () => {
    const { recentColours, rememberColour } = await freshModule()
    rememberColour('#ff0000')
    rememberColour('#00FF00')
    rememberColour('#ff0000')
    expect(recentColours.value).toEqual(['#ff0000', '#00ff00'])
  })

  it('keeps at most 9', async () => {
    const { recentColours, rememberColour } = await freshModule()
    for (let i = 1; i <= 12; i++) rememberColour('#0000' + i.toString(16).padStart(2, '0'))
    expect(recentColours.value).toHaveLength(9)
    expect(recentColours.value[0]).toBe('#00000c')
    expect(recentColours.value[8]).toBe('#000004')
  })

  it('ignores values that are not hex colours', async () => {
    const { recentColours, rememberColour } = await freshModule()
    rememberColour('')
    rememberColour('red')
    expect(recentColours.value).toEqual([])
  })

  it('survives a reload', async () => {
    const first = await freshModule()
    first.rememberColour('#123456')
    first.rememberColour('#abcdef')
    const second = await freshModule()
    expect(second.recentColours.value).toEqual(['#abcdef', '#123456'])
  })

  it('reads a broken saved value as empty', async () => {
    localStorage.setItem(KEY, '{not json')
    const { recentColours } = await freshModule()
    expect(recentColours.value).toEqual([])
  })
})
