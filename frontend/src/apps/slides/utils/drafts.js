import { DRAFTS_DB_NAME, draftsDbName } from '@/apps/slides/utils/slidesCaches'

const DB_VERSION = 1
const STORE = 'presentations'

let legacyDbDeleted = false

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export function openDraftsDb(dbName) {
  const request = indexedDB.open(dbName, DB_VERSION)
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains(STORE)) {
      request.result.createObjectStore(STORE, { keyPath: 'id' })
    }
  }

  return requestResult(request)
}

function draftsStore(db, mode) {
  return db.transaction(STORE, mode).objectStore(STORE)
}

async function putUnlessNewer(db, record) {
  const lookup = draftsStore(db, 'readonly').get(record.id)
  const storedDraft = await requestResult(lookup)
  if (storedDraft && storedDraft.updatedAt >= record.updatedAt) return

  await requestResult(draftsStore(db, 'readwrite').put(record))
}

async function moveDraftTo(owner, record) {
  const db = await openDraftsDb(draftsDbName(owner))
  const ownedRecord = { ...record, user: owner }
  try {
    await putUnlessNewer(db, ownedRecord)
  } finally {
    db.close()
  }
}

async function adoptDraft(legacyDb, record, previousUser) {
  const owner = record.user || previousUser
  if (!owner) {
    return
  }

  await moveDraftTo(owner, record)
  await requestResult(draftsStore(legacyDb, 'readwrite').delete(record.id))
}

export async function adoptLegacyDrafts(previousUser) {
  const legacyDb = await openDraftsDb(DRAFTS_DB_NAME)
  try {
    const records = await requestResult(draftsStore(legacyDb, 'readonly').getAll())
    for (const record of records) {
      await adoptDraft(legacyDb, record, previousUser)
    }

    const remainingCount = await requestResult(draftsStore(legacyDb, 'readonly').count())
    if (remainingCount) return
  } finally {
    legacyDb.close()
  }

  indexedDB.deleteDatabase(DRAFTS_DB_NAME)
  legacyDbDeleted = true
}

function openLegacyDb() {
  if (legacyDbDeleted) {
    return Promise.resolve(null)
  }

  const request = indexedDB.open(DRAFTS_DB_NAME)
  request.onupgradeneeded = () => request.transaction.abort()
  return requestResult(request).catch(() => null)
}

export async function unownedDrafts(id) {
  const legacyDb = await openLegacyDb()
  if (!legacyDb) {
    return []
  }

  try {
    if (!legacyDb.objectStoreNames.contains(STORE)) {
      return []
    }

    const records = await requestResult(draftsStore(legacyDb, 'readonly').getAll(id))
    return records.filter((record) => record.dirty && !record.user)
  } finally {
    legacyDb.close()
  }
}

export async function deleteUnownedDraft(shown) {
  const legacyDb = await openLegacyDb()
  if (!legacyDb) {
    return
  }

  try {
    await deleteIfUnchanged(legacyDb, shown)
  } finally {
    legacyDb.close()
  }
}

export async function settleDrafts(user, id) {
  const db = await openDraftsDb(draftsDbName(user || 'Guest'))
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      const kept = []
      const request = tx.objectStore(STORE).openCursor(id)
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return

        settleDraft(cursor, user, kept)
        cursor.continue()
      }

      tx.oncomplete = () => resolve(kept)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

function settleDraft(cursor, user, kept) {
  const draft = cursor.value
  if (!draft.dirty) {
    cursor.delete()
  } else if (!draft.user || draft.user === user) {
    kept.push(draft)
  }
}

export async function deleteDraft(user, shown) {
  const db = await openDraftsDb(draftsDbName(user || 'Guest'))
  try {
    await deleteIfUnchanged(db, shown)
  } finally {
    db.close()
  }
}

function deleteIfUnchanged(db, { id, updatedAt, content }) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    const request = tx.objectStore(STORE).get(id)
    request.onsuccess = () => {
      const stored = request.result
      if (stored?.updatedAt === updatedAt && JSON.stringify(stored.content) === content) {
        tx.objectStore(STORE).delete(id)
      }
    }

    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}
