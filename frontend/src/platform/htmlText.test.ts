import { describe, expect, it, vi } from 'vitest'

import { htmlText } from './htmlText'

describe('htmlText', () => {
  it('reads the words without building the markup in this page', () => {
    const create = vi.spyOn(document, 'createElement')

    expect(htmlText('Could not save <strong>Plan</strong><img src=x onerror=alert(1)>')).toBe(
      'Could not save Plan',
    )
    expect(create).not.toHaveBeenCalled()
  })

  it('is empty when there are no words', () => {
    expect(htmlText('<br>')).toBe('')
  })
})
