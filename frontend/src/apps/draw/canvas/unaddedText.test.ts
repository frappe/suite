import { afterEach, describe, expect, it, vi } from 'vitest'

import { offerUnaddedText } from './unaddedText'

const shown = vi.hoisted(() => ({ toasts: new Array<{ action: { onClick: () => void } }>() }))

vi.mock('@/platform/feedback', () => ({
  toast: {
    warning: (_text: string, options: { action: { onClick: () => void } }) =>
      shown.toasts.push(options),
  },
}))

afterEach(() => {
  shown.toasts.length = 0
})

describe('text typed when edit access goes', () => {
  it('can still be copied, since it could not be added to the drawing', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })

    offerUnaddedText('Ship it on Friday')
    shown.toasts[0]?.action.onClick()

    expect(writeText).toHaveBeenCalledWith('Ship it on Friday')
  })

  it('says nothing when nothing was typed', () => {
    offerUnaddedText('   ')
    expect(shown.toasts).toEqual([])
  })
})
