import { describe, expect, it } from 'vitest'

import { transitionKey as getTransitionKey } from '@/apps/slides/utils/transitionKey'

const element = (id: string, type: string) => ({
  id,
  type,
  left: 10,
  top: 10,
  width: 100,
  height: 100,
  content: '<p>hello</p>',
})

describe('magic move keys', () => {
  it('keys a table by its own id even when a refId is stored', () => {
    const table = { ...element('e1', 'table'), refId: 'r1' }

    expect(getTransitionKey(table)).toBe('e1')
    expect(getTransitionKey({ ...element('e2', 'text'), refId: 'r1' })).toBe('r1')
  })

  it('keys an element by any refId it holds, a number too, else by its own id', () => {
    expect(getTransitionKey({ ...element('e1', 'image'), refId: 'r1' })).toBe('r1')
    expect(getTransitionKey({ ...element('e1', 'image'), refId: 7 })).toBe(7)
    expect(getTransitionKey(element('e1', 'image'))).toBe('e1')
    expect(getTransitionKey({ ...element('e1', 'image'), refId: '' })).toBe('e1')
  })
})
