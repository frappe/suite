import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'

import { writeScene } from '../collab/scene'
import { readVersionBody, versionScene, versionState } from './versions'
import { json, liveVersion } from './versions.fakes'

const BOX = {
  id: 'box',
  x: 10,
  y: 20,
  width: 40,
  height: 20,
  rotation: 0,
  cornerRadius: 0,
  order: 1,
}

describe('reading a stored version', () => {
  it('reads the scene of a live drawing', async () => {
    const doc = new Y.Doc()
    writeScene(doc, { rectangles: [BOX], lines: [] })

    const body = await readVersionBody(await liveVersion(doc))

    expect(versionScene(body)).toEqual({ rectangles: [BOX], lines: [] })
  })

  it('reads the scene of a version saved before live editing', async () => {
    const body = await readVersionBody(
      json({ schema: 'drawing/1', content: { rectangles: [BOX], lines: [] } }),
    )

    expect(versionScene(body)).toEqual({ rectangles: [BOX], lines: [] })
  })

  it('refuses a version it does not know', async () => {
    await expect(readVersionBody(json({ schema: 'slides-document/2' }))).rejects.toThrow()
    await expect(readVersionBody(new TextEncoder().encode('not json'))).rejects.toThrow()
  })
})

describe('the state a version restores', () => {
  it('upgrades a version saved before live editing to a live state', async () => {
    const body = await readVersionBody(
      json({ schema: 'drawing/1', content: { rectangles: [BOX], lines: [] } }),
    )

    const found = versionState(body, 1024 * 1024)

    if (!('state' in found)) throw new Error('The old version was not upgraded')
    const doc = new Y.Doc()
    Y.applyUpdate(doc, found.state)
    expect(doc.getMap('rectangles').has('box')).toBe(true)
  })

  it('says an old version past the size cap is too large, and one it cannot draw is unreadable', async () => {
    const old = await readVersionBody(
      json({ schema: 'drawing/1', content: { rectangles: [BOX], lines: [] } }),
    )
    const broken = await readVersionBody(json({ schema: 'drawing/1', content: { rectangles: 3 } }))

    expect(versionState(old, 8)).toEqual({ refused: 'too_large' })
    expect(versionState(broken, 1024 * 1024)).toEqual({ refused: 'unreadable' })
  })

  it('says a live version past the size cap is too large', async () => {
    const doc = new Y.Doc()
    writeScene(doc, { rectangles: [BOX], lines: [] })

    const body = await readVersionBody(await liveVersion(doc))

    expect(versionState(body, 8)).toEqual({ refused: 'too_large' })
  })
})
