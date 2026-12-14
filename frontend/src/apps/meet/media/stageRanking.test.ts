import { expect, it, vi } from 'vitest'

import type { SharedStageState } from '../utils/sharedStage'
import { StageRanking } from './stageRanking'

it('swaps one slot for a sustained speaker and moves no one else', () => {
  vi.useFakeTimers()
  let state!: SharedStageState
  const ranking = new StageRanking((next) => (state = next))
  try {
    ranking.inventory(
      ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, video: id !== 'e' })),
      {},
    )
    const everyone = state.presentationOrders![5]
    ranking.activity(['e'])
    vi.advanceTimersByTime(1000)
    expect(state.presentationOrders![5]).toEqual(everyone)
    expect(state.presentationOrders![4]).toEqual(['a', 'b', 'c', 'e'])
  } finally {
    ranking.close()
    vi.useRealTimers()
  }
})
