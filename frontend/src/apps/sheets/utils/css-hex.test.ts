import { describe, expect, it } from 'vitest'

import { cssColourToHex } from './css-hex'

describe('cssColourToHex', () => {
  it('keeps hex and expands the short form', () => {
    expect(cssColourToHex('#FDE047')).toBe('#fde047')
    expect(cssColourToHex('#fa0')).toBe('#ffaa00')
  })

  it('reads rgb()', () => {
    expect(cssColourToHex('rgb(18, 171, 52)')).toBe('#12ab34')
    expect(cssColourToHex('rgb(18 171 52)')).toBe('#12ab34')
  })

  it('converts oklch() to sRGB hex', () => {
    expect(cssColourToHex('oklch(1 0 0)')).toBe('#ffffff')
    expect(cssColourToHex('oklch(0 0 0)')).toBe('#000000')
    expect(cssColourToHex('oklch(0.62796 0.25768 29.234)')).toBe('#ff0000')
    expect(cssColourToHex('oklch(45.201% 0.31321 264.052deg)')).toBe('#0000ff')
  })

  it('clamps colours outside sRGB', () => {
    expect(cssColourToHex('oklch(0.7 0.4 145)')).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('returns null for what it cannot read', () => {
    expect(cssColourToHex('var(--surface-red-2)')).toBeNull()
    expect(cssColourToHex('')).toBeNull()
    expect(cssColourToHex('red')).toBeNull()
  })
})
