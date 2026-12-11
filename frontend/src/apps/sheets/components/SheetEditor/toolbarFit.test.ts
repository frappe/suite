import { describe, expect, it } from 'vitest'

import { fitGroups } from './toolbarFit'

describe('fitGroups', () => {
  it('keeps every group when they all fit, with no room left for More tools', () => {
    expect(fitGroups([100, 100, 100], 304, 28, 2)).toBe(3)
  })

  it('keeps the groups that fit beside the More tools button', () => {
    expect(fitGroups([100, 100, 100], 300, 28, 2)).toBe(2)
    expect(fitGroups([100, 100, 100], 230, 28, 2)).toBe(1)
  })

  it('keeps no group when not even the first fits beside More tools', () => {
    expect(fitGroups([100, 100], 120, 28, 2)).toBe(0)
  })
})
