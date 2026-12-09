import { describe, expect, it } from 'vitest'

import { lineHeightFor } from '../utils/text-wrap.js'
import { chipFont } from './chip-geometry.js'
import { DEFAULT_FONT_SIZE } from './constants.js'

describe('default font size', () => {
  it('is 13px', () => {
    expect(DEFAULT_FONT_SIZE).toBe(13)
  })

  it('sets the line height and chip font of an unformatted cell', () => {
    expect(lineHeightFor({})).toBe(16)
    expect(chipFont({})).toBe(
      'normal normal 13px InterVar, Inter, ui-sans-serif, system-ui, sans-serif',
    )
  })
})
