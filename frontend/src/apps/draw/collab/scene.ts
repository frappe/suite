import * as Y from 'yjs'

import type { Shape } from '../canvas/selection'

export const ROOT = { rectangles: 'rectangles', lines: 'lines' } as const
export type Root = (typeof ROOT)[keyof typeof ROOT]

type FieldOf<T> = T extends unknown ? Exclude<keyof T, 'id'> : never
export type ShapeField = FieldOf<Shape>

export const SHAPE_FIELDS = [
  'arrowHeadFill',
  'backgroundColor',
  'cornerRadius',
  'crop',
  'curve',
  'end',
  'endBinding',
  'fill',
  'fontFamily',
  'fontSize',
  'fontStyle',
  'fontWeight',
  'groupId',
  'height',
  'kind',
  'label',
  'labelFill',
  'labelFontFamily',
  'labelFontSize',
  'labelFontStyle',
  'labelFontWeight',
  'labelTextAlign',
  'labelTextDecoration',
  'link',
  'naturalHeight',
  'naturalWidth',
  'opacity',
  'order',
  'points',
  'pressures',
  'rotation',
  'simulatePressure',
  'src',
  'start',
  'startBinding',
  'stroke',
  'strokeStyle',
  'strokeWidth',
  'text',
  'textAlign',
  'textDecoration',
  'width',
  'wrap',
  'x',
  'y',
] as const satisfies readonly ShapeField[]

const FIELDS = new Set<string>(SHAPE_FIELDS)

export function isShapeField(key: string): boolean {
  return FIELDS.has(key)
}

export interface ShapeRecord {
  root: Root
  fields: Map<string, string>
}

export type SceneRecord = Map<string, ShapeRecord>

export interface StoredShape {
  id: string
  [field: string]: unknown
}

type SceneShape = Shape | StoredShape

export interface PlainScene {
  rectangles: readonly SceneShape[]
  lines: readonly SceneShape[]
}

export interface StoredScene {
  rectangles: StoredShape[]
  lines: StoredShape[]
}

function rootOf(doc: Y.Doc, root: Root): Y.Map<unknown> {
  return doc.getMap(root)
}

interface SceneCache {
  shapes: WeakMap<Y.Map<unknown>, StoredShape>
  fields: WeakMap<object, Map<string, string>>
}

export interface SceneReader {
  read: () => StoredScene
  recordOf: (scene: PlainScene) => SceneRecord
  forget: (transaction: Y.Transaction) => void
}

function newCache(): SceneCache {
  return { shapes: new WeakMap(), fields: new WeakMap() }
}

export function sceneReader(doc: Y.Doc): SceneReader {
  const cache = newCache()
  return {
    read: () => readWith(doc, cache),
    recordOf: (scene) => recordWith(scene, cache),
    forget(transaction) {
      for (const type of transaction.changed.keys()) {
        if (type instanceof Y.Map) cache.shapes.delete(type)
      }
    },
  }
}

function shapesOf(doc: Y.Doc, root: Root, cache: SceneCache): StoredShape[] {
  const shapes: StoredShape[] = []
  for (const [id, item] of rootOf(doc, root).entries()) {
    if (!(item instanceof Y.Map)) continue
    const known = cache.shapes.get(item)
    if (known?.id === id) {
      shapes.push(known)
      continue
    }
    const shape: StoredShape = { id }
    for (const [key, value] of item.entries()) {
      if (isShapeField(key)) shape[key] = structuredClone(value)
    }
    cache.shapes.set(item, shape)
    shapes.push(shape)
  }
  return shapes.sort(byLayer)
}

function layerOf(shape: StoredShape): number {
  return typeof shape.order === 'number' ? shape.order : 0
}

function byLayer(one: StoredShape, other: StoredShape): number {
  return layerOf(one) - layerOf(other) || (one.id < other.id ? -1 : one.id > other.id ? 1 : 0)
}

export function readScene(doc: Y.Doc): StoredScene {
  return readWith(doc, newCache())
}

function readWith(doc: Y.Doc, cache: SceneCache): StoredScene {
  return {
    rectangles: shapesOf(doc, ROOT.rectangles, cache),
    lines: shapesOf(doc, ROOT.lines, cache),
  }
}

function fieldsOf(shape: SceneShape): Map<string, string> {
  const fields = new Map<string, string>()
  for (const [key, value] of Object.entries(shape)) {
    if (key === 'id' || value === undefined || !isShapeField(key)) continue
    fields.set(key, JSON.stringify(value))
  }
  return fields
}

export function recordOf(scene: PlainScene): SceneRecord {
  return recordWith(scene, newCache())
}

function recordWith(scene: PlainScene, cache: SceneCache): SceneRecord {
  const record: SceneRecord = new Map()
  for (const root of [ROOT.rectangles, ROOT.lines]) {
    for (const shape of scene[root]) record.set(shape.id, { root, fields: cachedFields(shape) })
  }
  return record

  function cachedFields(shape: SceneShape): Map<string, string> {
    let fields = cache.fields.get(shape)
    if (!fields) cache.fields.set(shape, (fields = fieldsOf(shape)))
    return fields
  }
}

function newItem(fields: Map<string, string>): Y.Map<unknown> {
  const item = new Y.Map<unknown>()
  for (const [key, value] of fields) item.set(key, JSON.parse(value))
  return item
}

function writeChangedFields(
  item: Y.Map<unknown>,
  before: Map<string, string>,
  after: Map<string, string>,
) {
  let changed = false
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const value = after.get(key)
    if (value === before.get(key)) continue
    changed = true
    if (value === undefined) item.delete(key)
    else item.set(key, JSON.parse(value))
  }
  return changed
}

export function writeChanges(doc: Y.Doc, before: SceneRecord, after: SceneRecord): string[] {
  const touched: string[] = []
  for (const [id, was] of before) {
    const now = after.get(id)
    if (now && now.root === was.root) continue
    rootOf(doc, was.root).delete(id)
    touched.push(id)
  }
  for (const [id, now] of after) {
    const was = before.get(id)
    const shapes = rootOf(doc, now.root)
    if (!was || was.root !== now.root) {
      shapes.set(id, newItem(now.fields))
      touched.push(id)
      continue
    }
    const item = shapes.get(id)
    if (!(item instanceof Y.Map)) continue
    if (!writeChangedFields(item, was.fields, now.fields)) continue
    touched.push(id)
  }
  return touched
}

export function writeScene(doc: Y.Doc, scene: PlainScene) {
  doc.transact(() => {
    writeChanges(doc, recordOf(readScene(doc)), recordOf(scene))
  })
}
