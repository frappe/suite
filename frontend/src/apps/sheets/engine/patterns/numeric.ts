import type { Detector } from './types.js'

export const numericDetector: Detector = {
  detect(values) {
    const nums = _asNumbers(values)
    if (!nums) return null
    if (nums.length < 2) return null
    const step = _detectStep(nums)
    if (step === null) return null
    const anchor = nums[nums.length - 1] ?? 0
    const anchor0 = nums[0] ?? 0
    return {
      kind: 'numeric',
      confidence: 0.85,
      next(offset, dir = 1) {
        const a = dir > 0 ? anchor : anchor0
        return a + dir * offset * step
      },
    }
  },
}

export function _detectStep(nums: readonly number[]): number | null {
  if (nums.length < 2) return null
  const step = (nums[1] ?? 0) - (nums[0] ?? 0)
  for (let i = 2; i < nums.length; i++) {
    if (Math.abs((nums[i] ?? 0) - (nums[i - 1] ?? 0) - step) > 1e-9) return null
  }
  return step
}

export function _asNumbers(vals: readonly unknown[]): number[] | null {
  if (!vals.every((v) => v !== null && v !== '' && !isNaN(Number(v)))) return null
  return vals.map(Number)
}
