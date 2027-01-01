import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { createChimePlayer } from './chimePlayer'

let activated = false
let speakerFails = false
let contexts: FakeAudioContext[] = []

class FakeAudioContext {
  state = 'suspended'
  currentTime = 0
  destination = {}
  started = 0
  sink = ''
  constructor() {
    contexts.push(this)
  }
  node() {
    const param = { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }
    return {
      gain: param,
      frequency: param,
      connect: (next: unknown) => next,
      start: () => this.started++,
      stop() {},
    }
  }
  createOscillator = () => this.node()
  createGain = () => this.node()
  createBiquadFilter = () => this.node()
  resume() {
    if (!activated) return new Promise<void>(() => {})
    this.state = 'running'
    return Promise.resolve()
  }
  setSinkId(id: string) {
    if (speakerFails && id) return Promise.reject(new Error('The speaker is gone'))
    this.sink = id
    return Promise.resolve()
  }
  close() {
    this.state = 'closed'
    return Promise.resolve()
  }
}

beforeEach(() => {
  activated = false
  speakerFails = false
  contexts = []
  vi.useFakeTimers()
  vi.stubGlobal('AudioContext', FakeAudioContext)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function player(speaker = () => '') {
  const created = createChimePlayer(speaker)
  onTestFinished(() => created.close())
  return created
}

async function play(chimes: ReturnType<typeof player>) {
  const playing = chimes.play('lobby')
  await vi.advanceTimersByTimeAsync(500)
  await playing
}

describe('chime player', () => {
  it.each(['click', 'keydown'])(
    'unlocks sound on a %s for a chime that comes later',
    async (event) => {
      const chimes = player()
      activated = true
      document.body.dispatchEvent(new Event(event, { bubbles: true }))
      activated = false
      await play(chimes)
      expect(contexts).toHaveLength(1)
      expect(contexts[0].started).toBeGreaterThan(0)
    },
  )

  it('drops a chime the browser blocks instead of playing it late', async () => {
    const chimes = player()
    await play(chimes)
    activated = true
    document.body.dispatchEvent(new Event('click', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(contexts[0].started).toBe(0)
  })

  it('plays through the chosen speaker, or the default when that one is gone', async () => {
    activated = true
    let speaker = 'headset'
    const chimes = player(() => speaker)
    await play(chimes)
    expect(contexts[0].sink).toBe('headset')
    const { started } = contexts[0]
    speaker = 'unplugged'
    speakerFails = true
    await play(chimes)
    expect(contexts[0].sink).toBe('')
    expect(contexts[0].started).toBeGreaterThan(started)
  })

  it('releases audio when the meeting closes', async () => {
    activated = true
    const chimes = player()
    await play(chimes)
    const { started } = contexts[0]
    chimes.close()
    document.body.dispatchEvent(new Event('click', { bubbles: true }))
    await play(chimes)
    expect(contexts).toHaveLength(1)
    expect(contexts[0]).toMatchObject({ state: 'closed', started })
  })
})
