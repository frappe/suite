import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'

import type { RectangleShape } from '../canvas/scene'
import { openLiveScene } from './liveScene'
import { readScene, writeScene, type PlainScene, type StoredScene } from './scene'

interface Tab {
  doc: Y.Doc
  scene: PlainScene
  shown: StoredScene[]
  busy: boolean
  writable: boolean
}

function box(id: string, changes: Partial<RectangleShape> = {}) {
  return { id, x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 8, ...changes }
}

function linked() {
  const tabs: Tab[] = []
  function tab() {
    const doc = new Y.Doc()
    const opened: Tab = {
      doc,
      scene: { rectangles: [], lines: [] },
      shown: [],
      busy: false,
      writable: true,
    }
    doc.on('update', (update: Uint8Array, origin: unknown) => {
      if (origin === 'remote') return
      for (const other of tabs) if (other !== opened) Y.applyUpdate(other.doc, update, 'remote')
    })
    tabs.push(opened)
    const live = openLiveScene(doc, {
      scene: () => opened.scene,
      show: (scene) => {
        opened.shown.push(scene)
        opened.scene = structuredClone(scene)
      },
      isBusy: () => opened.busy,
      canWrite: () => opened.writable,
    })
    return { tab: opened, live }
  }
  return { one: tab(), other: tab() }
}

describe('a drawing two people edit live', () => {
  it('keeps both people’s changes to different fields of one shape', () => {
    const { one, other } = linked()
    one.tab.scene = { rectangles: [box('a')], lines: [] }
    one.live.push()

    other.tab.busy = true
    one.tab.scene = { rectangles: [box('a', { x: 50 })], lines: [] }
    other.tab.scene = { rectangles: [box('a', { fill: '#ffe7e7' })], lines: [] }
    one.live.push()
    other.tab.busy = false
    other.live.push()

    expect(readScene(one.tab.doc).rectangles).toEqual([box('a', { x: 50, fill: '#ffe7e7' })])
    expect(one.tab.scene.rectangles).toEqual([box('a', { x: 50, fill: '#ffe7e7' })])
  })

  it('waits for a gesture to end before showing what someone else changed', () => {
    const { one, other } = linked()
    one.tab.busy = true
    other.tab.scene = { rectangles: [box('b')], lines: [] }
    other.live.push()
    expect(one.tab.shown).toEqual([])

    one.tab.busy = false
    one.live.settle()
    expect(one.tab.shown.at(-1)?.rectangles).toEqual([box('b')])
  })

  it('undoes only this person’s change, leaving another person’s shape', () => {
    const { one, other } = linked()
    one.tab.scene = { rectangles: [box('mine')], lines: [] }
    one.live.push()
    other.tab.scene = { rectangles: [box('mine'), box('theirs')], lines: [] }
    other.live.push()

    expect(one.live.undo()).toBe(true)

    expect(readScene(one.tab.doc).rectangles.map(({ id }) => id)).toEqual(['theirs'])
    expect(one.live.redo()).toBe(true)
    expect(
      readScene(one.tab.doc)
        .rectangles.map(({ id }) => id)
        .sort(),
    ).toEqual(['mine', 'theirs'])
  })

  it('undoes a continued run of pushes as one step', () => {
    const { one } = linked()
    one.tab.scene = { rectangles: [box('a')], lines: [] }
    one.live.push()
    one.tab.scene = { rectangles: [box('a', { x: 1 })], lines: [] }
    one.live.push()
    one.tab.scene = { rectangles: [box('a', { x: 2 })], lines: [] }
    one.live.push(true)
    one.tab.scene = { rectangles: [box('a', { x: 3 })], lines: [] }
    one.live.push(true)

    expect(one.live.undo()).toBe(true)
    expect(readScene(one.tab.doc).rectangles).toEqual([box('a')])
    expect(one.live.undo()).toBe(true)
    expect(readScene(one.tab.doc).rectangles).toEqual([])
  })

  it('writes nothing from a tab that may not edit', () => {
    const { one } = linked()
    one.tab.writable = false
    one.tab.scene = { rectangles: [box('a')], lines: [] }

    expect(one.live.push()).toEqual([])
    expect(readScene(one.tab.doc).rectangles).toEqual([])
  })

  it('does not bring back a shape someone else deleted when this tab edits it', () => {
    const { one, other } = linked()
    writeScene(one.tab.doc, { rectangles: [box('a')], lines: [] })
    one.tab.scene = { rectangles: [box('a')], lines: [] }
    one.tab.busy = true
    other.tab.scene = { rectangles: [], lines: [] }
    other.live.push()

    one.tab.scene = { rectangles: [box('a', { x: 5 })], lines: [] }
    one.tab.busy = false
    one.live.push()

    expect(readScene(one.tab.doc).rectangles).toEqual([])
    expect(one.tab.scene.rectangles).toEqual([])
  })

  it('reads again only the shapes someone else changed', () => {
    const { one, other } = linked()
    one.tab.scene = { rectangles: [box('a'), box('b'), box('c')], lines: [] }
    one.live.push()
    const before = other.tab.shown.at(-1)!.rectangles

    one.tab.scene = { rectangles: [box('a'), box('b', { x: 40 }), box('c')], lines: [] }
    one.live.push()
    const after = other.tab.shown.at(-1)!.rectangles

    expect(after.map((shape) => before.includes(shape))).toEqual([true, false, true])
    expect(after[1]).toMatchObject({ id: 'b', x: 40 })
  })

  it('reads a shape again after this tab undoes its own change', () => {
    const { one } = linked()
    one.tab.scene = { rectangles: [box('a')], lines: [] }
    one.live.push()
    one.tab.scene = { rectangles: [box('a', { x: 30 })], lines: [] }
    one.live.push()

    one.live.undo()

    expect(one.tab.shown.at(-1)!.rectangles[0]).toMatchObject({ id: 'a', x: 0 })
  })
})
