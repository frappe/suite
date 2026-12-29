import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, type EffectScope } from 'vue'

import { useStageMotion } from './useStageMotion'

let scope: EffectScope
beforeEach(() => {
  vi.useFakeTimers()
  scope = effectScope()
})
afterEach(() => {
  scope.stop()
  vi.useRealTimers()
})

it('follows a resize exactly but animates a rearrangement, even one a resize caused', async () => {
  const width = ref(0)
  const signature = ref('')
  const { isFollowing } = scope.run(() => useStageMotion({ width, height: ref(700), signature }))!
  width.value = 1400
  signature.value = 'grid'
  await nextTick()
  expect(isFollowing.value).toBe(true)
  vi.advanceTimersByTime(200)
  expect(isFollowing.value).toBe(false)

  width.value = 1390
  await nextTick()
  expect(isFollowing.value).toBe(true)

  width.value = 1000
  signature.value = 'fewer columns'
  await nextTick()
  expect(isFollowing.value).toBe(false)
  width.value = 990
  await nextTick()
  expect(isFollowing.value).toBe(false)

  vi.advanceTimersByTime(500)
  width.value = 980
  await nextTick()
  expect(isFollowing.value).toBe(true)
})

it('animates when a side panel takes its width at once', async () => {
  const width = ref(1400)
  const { isFollowing } = scope.run(() =>
    useStageMotion({ width, height: ref(700), signature: ref('grid') }),
  )!
  width.value = 1016
  await nextTick()
  expect(isFollowing.value).toBe(false)
})
