import { describe, expect, it } from 'vitest'

import { toast } from '../../../node_modules/frappe-ui/src/components/Toast/toast'

const METHODS_CALLED = ['success', 'error', 'promise', 'dismiss'] as const

describe('frappe-ui toast', () => {
  it('still has every method the toast helpers call', () => {
    for (const method of METHODS_CALLED) expect(typeof toast[method]).toBe('function')
  })
})
