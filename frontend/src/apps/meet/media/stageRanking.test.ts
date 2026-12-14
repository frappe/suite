import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SharedStageState } from '../utils/sharedStage'
import { StageRanking } from './stageRanking'

describe('StageRanking', () => {
  afterEach(() => vi.useRealTimers())

  it('keeps everyone in place and swaps one slot only after a sustained speaker', () => {
    vi.useFakeTimers()
    let state: SharedStageState | undefined
    const ranking = new StageRanking((next) => (state = next))
    ranking.inventory(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, video: id !== 'f' })),
      {},
    )
    const everyone = state!.presentationOrders![6]
    const four = state!.presentationOrders![4]
    expect(four).toEqual(['a', 'b', 'c', 'd'])

    ranking.activity(['f'])
    vi.advanceTimersByTime(500)
    ranking.activity(['f'])
    expect(state!.presentationOrders![4]).toEqual(four)

    vi.advanceTimersByTime(600)
    ranking.activity(['f'])
    expect(state!.presentationOrders![6]).toEqual(everyone)
    expect(state!.presentationOrders![4]).toEqual(['a', 'b', 'c', 'f'])
    ranking.close()
  })
})
