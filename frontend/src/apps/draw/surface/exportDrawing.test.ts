import { expect, it, vi } from 'vitest'

import type { ImageShape, RectangleShape } from '../canvas/scene'
import { canExport, exportDrawing, loadPictures, pngScale } from './exportDrawing'

const box: RectangleShape = {
  id: 'box',
  x: 0,
  y: 0,
  width: 40,
  height: 40,
  rotation: 0,
  cornerRadius: 0,
}
const picture = (id: string, src: string): ImageShape => ({ ...box, id, kind: 'image', src })

function respond(body: string, ok = true) {
  return Promise.resolve(new Response(body, { status: ok ? 200 : 404 }))
}

it('turns pictures into data, and marks the ones that fail or are refused as missing', async () => {
  const fetchFile = vi.fn((url: string) => respond('pixels', url !== '/broken'))
  const urls = new Map([
    ['ok', '/ok'],
    ['broken', '/broken'],
    ['inline', 'data:x,1'],
  ])

  const pictures = await loadPictures(
    ['ok', 'broken', 'inline', 'refused', 'throws'],
    async (source) => {
      if (source === 'throws') throw new Error('offline')
      return urls.get(source) ?? ''
    },
    fetchFile,
  )

  expect(pictures.get('ok')).toMatch(/^data:/)
  expect(pictures.get('broken')).toBe('')
  expect(pictures.get('inline')).toBe('data:x,1')
  expect(pictures.get('refused')).toBe('')
  expect(pictures.get('throws')).toBe('')
  expect(fetchFile).not.toHaveBeenCalledWith('data:x,1')
})

it('still gives the file when a picture is left out, and lists the missing picture', async () => {
  const result = await exportDrawing({
    scene: { rectangles: [box, picture('photo', 'lost')], lines: [] },
    selection: [],
    format: 'svg',
    loadPicture: async () => '',
    fetch: () => respond('font'),
  })

  expect(result.missing).toEqual(['lost'])
  const svg = await result.file!.text()
  expect(svg).toContain('data-shape-id="box"')
  expect(svg).not.toContain('data-shape-id="photo"')
  expect(result.file?.type).toBe('image/svg+xml')
})

it('gives no file but still lists the pictures when every picture failed', async () => {
  const result = await exportDrawing({
    scene: { rectangles: [picture('photo', 'lost')], lines: [] },
    selection: [],
    format: 'png',
    loadPicture: async () => '',
    fetch: () => respond(''),
  })

  expect(result).toEqual({ file: null, missing: ['lost'] })
})

it('cannot export an empty drawing or a selection of shapes that are gone', async () => {
  const empty = { rectangles: [], lines: [] }

  expect(canExport(empty, [])).toBe(false)
  expect(canExport({ rectangles: [box], lines: [] }, ['gone'])).toBe(false)
  expect(canExport({ rectangles: [box], lines: [] }, [])).toBe(true)
  expect(
    await exportDrawing({
      scene: empty,
      selection: [],
      format: 'png',
      loadPicture: async () => '',
      fetch: () => respond(''),
    }),
  ).toEqual({ file: null, missing: [] })
})

it('saves PNGs at twice the size, shrinking only drawings too big for a canvas', () => {
  expect(pngScale(800, 600)).toBe(2)
  expect(pngScale(20000, 100)).toBeCloseTo(16384 / 20000)
  expect(pngScale(12000, 12000) * 12000).toBeLessThanOrEqual(16384)
})
