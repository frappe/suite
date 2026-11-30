import { describe, expect, it } from 'vitest'

import { getTextWrap, isWrapText, lineHeightFor, WRAP_MODES, wrapLines } from './text-wrap.js'

const mono = (t) => t.length * 10

describe('getTextWrap', () => {
  it('returns "overflow" for missing format / missing field', () => {
    expect(getTextWrap()).toBe('overflow')
    expect(getTextWrap(null)).toBe('overflow')
    expect(getTextWrap({})).toBe('overflow')
  })

  it('returns the new-style enum when set', () => {
    expect(getTextWrap({ textWrap: 'overflow' })).toBe('overflow')
    expect(getTextWrap({ textWrap: 'clip' })).toBe('clip')
    expect(getTextWrap({ textWrap: 'wrap' })).toBe('wrap')
  })

  it('falls back to legacy wrapText boolean — true → "wrap"', () => {
    expect(getTextWrap({ wrapText: true })).toBe('wrap')
  })

  it('legacy wrapText: false → "overflow" (new default, not "clip")', () => {
    expect(getTextWrap({ wrapText: false })).toBe('overflow')
  })

  it('new field wins over legacy field', () => {
    expect(getTextWrap({ textWrap: 'clip', wrapText: true })).toBe('clip')
    expect(getTextWrap({ textWrap: 'overflow', wrapText: true })).toBe('overflow')
  })

  it('rejects unknown enum values and falls through to fallbacks', () => {
    expect(getTextWrap({ textWrap: 'bogus' })).toBe('overflow')
    expect(getTextWrap({ textWrap: 'bogus', wrapText: true })).toBe('wrap')
  })
})

describe('isWrapText', () => {
  it('true only for wrap mode', () => {
    expect(isWrapText({ textWrap: 'wrap' })).toBe(true)
    expect(isWrapText({ wrapText: true })).toBe(true)
    expect(isWrapText({ textWrap: 'overflow' })).toBe(false)
    expect(isWrapText({ textWrap: 'clip' })).toBe(false)
    expect(isWrapText({})).toBe(false)
  })
})

describe('WRAP_MODES', () => {
  it('exposes the three valid modes', () => {
    expect(WRAP_MODES).toEqual(['overflow', 'clip', 'wrap'])
  })
})

describe('lineHeightFor', () => {
  it('keeps the default 13px font at the historical 16px pitch', () => {
    expect(lineHeightFor({})).toBe(16)
    expect(lineHeightFor(null)).toBe(16)
    expect(lineHeightFor({ fontSize: 13 })).toBe(16)
  })

  it('scales with font size so large text does not overlap', () => {
    expect(lineHeightFor({ fontSize: 24 })).toBe(30)
    expect(lineHeightFor({ fontSize: 24 })).toBeGreaterThan(24)
    expect(lineHeightFor({ fontSize: 40 })).toBe(50)
  })
})

describe('wrapLines', () => {
  it('breaks on hard newlines regardless of width', () => {
    expect(wrapLines('a\nb\nc', 1000, mono)).toEqual(['a', 'b', 'c'])
  })

  it('preserves blank lines from consecutive newlines', () => {
    expect(wrapLines('a\n\nb', 1000, mono)).toEqual(['a', '', 'b'])
  })

  it('soft-wraps a long paragraph — one hard line becomes several visual lines', () => {
    const lines = wrapLines('hello world', 50, mono)
    expect(lines.length).toBeGreaterThan(1)
    expect(lines).toEqual(['hello', 'world'])
  })

  it('combines hard newlines with soft-wrapping', () => {
    expect(wrapLines('aa bb\ncc', 20, mono)).toEqual(['aa', 'bb', 'cc'])
  })

  it('moves a whole word to the next line instead of splitting it', () => {
    expect(wrapLines('Strike me through on every wrapped line please', 150, mono)).toEqual([
      'Strike me',
      'through on',
      'every wrapped',
      'line please',
    ])
  })

  it('splits by letters only a word wider than the cell, starting on its own line', () => {
    expect(wrapLines('ab abcdefgh', 40, mono)).toEqual(['ab', 'abcd', 'efgh'])
    expect(wrapLines('abcdefgh ab', 40, mono)).toEqual(['abcd', 'efgh', 'ab'])
  })
})
