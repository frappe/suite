import 'fake-indexeddb/auto'

import { beforeEach, expect, it } from 'vitest'

import { addsToScene, draftFile, readOldDrafts, removeOldDraft } from './oldDrafts'

const box = { id: 'box', x: 0, y: 0, width: 10, height: 10, rotation: 0, cornerRadius: 0 }

function putDrafts(entries: Record<string, unknown>) {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('draw-next-drafts', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('drafts')
    request.onsuccess = () => {
      const db = request.result
      const transaction = db.transaction('drafts', 'readwrite')
      for (const [key, value] of Object.entries(entries))
        transaction.objectStore('drafts').put(value, key)
      transaction.oncomplete = () => {
        db.close()
        resolve()
      }
      transaction.onerror = () => reject(transaction.error)
    }
  })
}

function databases() {
  return indexedDB.databases().then((found) => found.map((db) => db.name))
}

beforeEach(async () => {
  for (const name of await databases()) {
    await new Promise((resolve) => {
      const request = indexedDB.deleteDatabase(name!)
      request.onsuccess = request.onerror = resolve
    })
  }
})

it('reads the drafts of one person and drawing, newest first, from the old database', async () => {
  await putDrafts({
    'ana@example.com:drawing-1:a': { content: { rectangles: [box], lines: [] }, updatedAt: 1 },
    'ana@example.com:drawing-1:b': {
      content: { rectangles: [{ ...box, x: 5 }], lines: [] },
      updatedAt: 2,
    },
    'ana@example.com:drawing-10:c': { content: { rectangles: [], lines: [] }, updatedAt: 3 },
    'ben@example.com:drawing-1:d': { content: { rectangles: [], lines: [] }, updatedAt: 4 },
  })

  const drafts = await readOldDrafts('ana@example.com', 'drawing-1')

  expect(drafts.map((draft) => [draft.key, draft.savedAt])).toEqual([
    ['ana@example.com:drawing-1:b', 2],
    ['ana@example.com:drawing-1:a', 1],
  ])
  expect(drafts[0]!.scene.rectangles[0]).toMatchObject({ id: 'box', x: 5 })
})

it('clears one draft and leaves the others', async () => {
  await putDrafts({
    'ana@example.com:drawing-1:a': { content: { rectangles: [box], lines: [] }, updatedAt: 1 },
    'ana@example.com:drawing-1:b': { content: { rectangles: [box], lines: [] }, updatedAt: 2 },
  })

  await removeOldDraft('ana@example.com:drawing-1:b')

  const left = await readOldDrafts('ana@example.com', 'drawing-1')
  expect(left.map((draft) => draft.key)).toEqual(['ana@example.com:drawing-1:a'])
})

it('finds nothing, and creates no database, where the old app never ran', async () => {
  expect(await readOldDrafts('ana@example.com', 'drawing-1')).toEqual([])
  expect(await databases()).toEqual([])
})

it('tells whether a draft would change the drawing', () => {
  const drawing = { rectangles: [box], lines: [] }

  expect(addsToScene({ rectangles: [box], lines: [] }, drawing)).toBe(false)
  expect(addsToScene({ rectangles: [{ ...box, x: 4 }], lines: [] }, drawing)).toBe(true)
  expect(addsToScene({ rectangles: [{ ...box, id: 'new' }], lines: [] }, drawing)).toBe(true)
})

it('downloads a draft in the format Draw pastes', async () => {
  const file = draftFile({ key: 'k', scene: { rectangles: [box], lines: [] }, savedAt: null })

  expect(JSON.parse(await file.text())).toEqual({
    format: 'draw',
    scene: { rectangles: [box], lines: [] },
  })
})
