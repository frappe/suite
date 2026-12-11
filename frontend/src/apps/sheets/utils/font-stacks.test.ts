import { describe, expect, it } from 'vitest'

import { FONT_FAMILY_STACK, ownFontName } from './font-stacks.js'

describe('ownFontName', () => {
  it('names the font a file gave a cell', () => {
    expect(ownFontName(`"Arial", ${FONT_FAMILY_STACK.inter}`)).toBe('Arial')
    expect(ownFontName(`"Segoe UI", ${FONT_FAMILY_STACK.inter}`)).toBe('Segoe UI')
  })

  it('leaves the built-in fonts and cells with no font to the toolbar list', () => {
    for (const stack of Object.values(FONT_FAMILY_STACK)) expect(ownFontName(stack)).toBeNull()
    expect(ownFontName(undefined)).toBeNull()
    expect(ownFontName('')).toBeNull()
  })
})
