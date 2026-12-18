import { expect, it, vi } from 'vitest'

import { EXPORT_MARGIN, exportBounds, exportShapes, fontsUsed, renderExportSvg } from './export'
import type { ImageShape, LineShape, RectangleShape, TextShape } from './scene'
import type { Scene } from './selection'

vi.mock('./text-layout', async (original) => ({
  ...(await original<typeof import('./text-layout')>()),
  layoutText: (text: string, width: number, fontSize: number) => ({
    lines: text.split('\n'),
    width,
    contentWidth: width,
    height: fontSize * 1.25,
    lineHeight: fontSize * 1.25,
    baseline: fontSize,
  }),
}))

const box: RectangleShape = {
  id: 'box',
  x: 100,
  y: 50,
  width: 200,
  height: 100,
  rotation: 0,
  cornerRadius: 8,
}
const far: RectangleShape = { ...box, id: 'far', x: 5000, y: 5000, order: 2 }
const line: LineShape = {
  id: 'line',
  kind: 'line',
  start: { x: 0, y: 0 },
  end: { x: 100, y: 0 },
  curve: 40,
}

function parse(svg: string): Element {
  return new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
}

function render(shapes: Scene['rectangles'][number][] | LineShape[], options = {}) {
  const result = renderExportSvg(shapes, { pictures: new Map(), ...options })
  if (!result) throw new Error('Nothing rendered')
  return { ...result, root: parse(result.svg) }
}

it('crops the export to the shapes plus their stroke, with an even margin', () => {
  const { root, width, height } = render([box])

  expect(EXPORT_MARGIN).toBe(16)
  expect(width).toBe(200 + 2 + 32)
  expect(height).toBe(100 + 2 + 32)
  expect(root.getAttribute('viewBox')).toBe(`${100 - 1 - 16} ${50 - 1 - 16} 234 134`)
})

it('bounds a curved line by the curve, not by its bend handle', () => {
  const bounds = exportBounds([line])!

  expect(bounds.y).toBeCloseTo(-1)
  expect(bounds.height).toBeCloseTo(20 + 2)
})

it('bounds a rotated ellipse by its outline, not by its rotated corners', () => {
  const ellipse = { ...box, kind: 'ellipse' as const, width: 100, height: 100, rotation: 45 }
  const bounds = exportBounds([ellipse])!

  expect(bounds.width).toBeCloseTo(102)
})

it('exports only the selected shapes when there is a selection, else the whole drawing', () => {
  const scene: Scene = { rectangles: [far, box], lines: [line] }

  expect(exportShapes(scene, ['box']).map((shape) => shape.id)).toEqual(['box'])
  expect(exportShapes(scene, []).map((shape) => shape.id)).toEqual(['line', 'box', 'far'])
  expect(exportShapes(scene, ['gone'])).toEqual([])
  expect(exportShapes({ rectangles: [], lines: [] }, [])).toEqual([])
  expect(renderExportSvg([], { pictures: new Map() })).toBeUndefined()
})

it('draws light colours on white, whatever the theme, with no theme variables left', () => {
  const filled = { ...box, fill: '#e6f4ff', stroke: '#0289f7', strokeStyle: 'dashed' as const }
  const label = { ...box, id: 'label', y: 300, label: 'Hello' }
  const { svg, root } = render([filled, label])

  expect(svg).not.toContain('var(')
  expect(root.querySelector('[data-export-background]')?.getAttribute('fill')).toBe('#ffffff')
  const rect = root.querySelector('[data-shape-id="box"] rect')!
  expect(rect.getAttribute('fill')).toBe('#e6f4ff')
  expect(rect.getAttribute('stroke')).toBe('#0289f7')
  expect(rect.getAttribute('stroke-dasharray')).toBe('8 5')
  const defaultInk = root.querySelector('[data-shape-id="label"] rect')!.getAttribute('stroke')
  expect(defaultInk).toBe('#171717')
  expect(root.querySelector('[data-shape-id="label"] text')?.getAttribute('fill')).toBe('#171717')
})

it('leaves the background out when asked for a transparent one', () => {
  const { root } = render([box], { transparent: true })

  expect(root.querySelector('[data-export-background]')).toBeNull()
})

it('writes text with its font, and embeds the handwritten font as data', () => {
  const note: TextShape = {
    ...box,
    kind: 'text',
    text: 'Plan <A> & B',
    fontSize: 20,
    wrap: false,
    fontWeight: 700,
  }
  const { root } = render([note], {
    fonts: [{ family: 'Shantell', source: 'data:font/woff2;base64,AAAA' }],
  })

  const text = root.querySelector('text')!
  expect(text.textContent).toBe('Plan <A> & B')
  expect(text.getAttribute('font-family')).toBe("'Shantell', cursive")
  expect(text.getAttribute('font-weight')).toBe('700')
  expect(text.getAttribute('font-size')).toBe('20')
  expect(root.querySelector('style')?.textContent).toContain(
    "@font-face{font-family:'Shantell';src:url(data:font/woff2;base64,AAAA)",
  )
})

it('embeds pictures as data and leaves out the ones that could not be loaded', () => {
  const picture: ImageShape = { ...box, kind: 'image', src: 'shown' }
  const missing: ImageShape = { ...box, id: 'missing', kind: 'image', src: 'lost' }
  const { root } = render([picture, missing], {
    pictures: new Map([['shown', 'data:image/png;base64,BBBB']]),
  })

  expect(root.querySelector('[data-shape-id="box"] image')?.getAttribute('href')).toBe(
    'data:image/png;base64,BBBB',
  )
  expect(root.querySelector('[data-shape-id="box"] clipPath')).not.toBeNull()
  expect(root.querySelector('[data-shape-id="missing"]')).toBeNull()
})

it('draws an arrow as its filled outline with the head colour', () => {
  const arrow: LineShape = { ...line, kind: 'arrow', curve: 0, arrowHeadFill: '#e03636' }
  const { root } = render([arrow])

  const stops = [...root.querySelectorAll('stop')].map((stop) => stop.getAttribute('stop-color'))
  expect(stops).toEqual(['#171717', '#e03636'])
  expect(root.querySelector('path')?.getAttribute('fill')).toMatch(/^url\(#export-arrow-/)
})

it('keeps the shapes in stacking order', () => {
  const under = { ...box, id: 'under', order: 1 }
  const over = { ...box, id: 'over', order: 2 }
  const { root } = render(exportShapes({ rectangles: [over, under], lines: [] }, []))

  expect(
    [...root.querySelectorAll('[data-shape-id]')].map((g) => g.getAttribute('data-shape-id')),
  ).toEqual(['under', 'over'])
})

it('bounds an arrow by its drawn outline, so its margin matches the other sides', () => {
  const arrow: LineShape = { ...line, kind: 'arrow', curve: 0 }
  const bounds = exportBounds([arrow])!

  expect(bounds.x).toBeCloseTo(0, 0)
  expect(bounds.x + bounds.width).toBeCloseTo(100, 0)
  expect(bounds.height).toBeLessThan(2 * 2.2 * 2 * 1.12)
})

it('lists the CSS font families the exported text uses', () => {
  const note = { ...box, kind: 'text' as const, text: 'a', fontSize: 16, wrap: false }
  const labelled = { ...box, id: 'l', label: 'x', labelFontFamily: 'inter' as const }

  expect(fontsUsed([note, labelled, line]).sort()).toEqual(['InterVar', 'Shantell'])
  expect(fontsUsed([box])).toEqual([])
})
