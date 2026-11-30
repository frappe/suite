import { randomId } from '@/platform/random-id'
import { getCookieSessionUser } from '@/platform/session'

export interface RecoveryCopy {
  savedAt: string
  slides: unknown[]
  sticky?: boolean | undefined
  downloaded?: boolean
}

function keyPrefix() {
  const user = getCookieSessionUser() ?? 'Guest'
  return `suite:slides-recovery:${user}:`
}

function listKey(node: string) {
  return `${keyPrefix()}${node}`
}

function recordKey(node: string, id: string) {
  return `${listKey(node)}:${id}`
}

function markKey(node: string, kind: 'downloaded' | 'dismissed', id: string, copy: RecoveryCopy) {
  return `${listKey(node)}:${kind}:${id}:${hashOf(copy)}`
}

const PAGE_LOAD = randomId()
let writes = 0

export function recoveryNodes(): string[] {
  try {
    const prefix = keyPrefix()
    const nodes = Object.keys(localStorage).flatMap((stored) =>
      stored.startsWith(prefix) ? [stored.slice(prefix.length).split(':')[0]!] : [],
    )
    return [...new Set(nodes)]
  } catch {
    return []
  }
}

interface StoredCopy extends RecoveryCopy {
  seq?: number
}

function isStored(copy: unknown): copy is StoredCopy {
  return isCopy(copy) && (!('seq' in copy) || typeof copy.seq === 'number')
}

function isCopy(copy: unknown): copy is RecoveryCopy {
  return (
    !!copy &&
    typeof copy === 'object' &&
    'slides' in copy &&
    Array.isArray(copy.slides) &&
    'savedAt' in copy &&
    typeof copy.savedAt === 'string' &&
    (!('sticky' in copy) || copy.sticky === undefined || typeof copy.sticky === 'boolean') &&
    (!('downloaded' in copy) ||
      copy.downloaded === undefined ||
      typeof copy.downloaded === 'boolean')
  )
}

function parsed(value: string | null) {
  try {
    const read: unknown = JSON.parse(value ?? 'null')
    return read
  } catch {
    return null
  }
}

function hashOf(copy: RecoveryCopy) {
  const text = JSON.stringify([copy.savedAt, copy.slides])
  let [first, second] = [0xdeadbeef, 0x41c6ce57]
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at)
    first = Math.imul(first ^ code, 2654435761)
    second = Math.imul(second ^ code, 1597334677)
  }
  first =
    Math.imul(first ^ (first >>> 16), 2246822507) ^ Math.imul(second ^ (second >>> 13), 3266489909)
  second =
    Math.imul(second ^ (second >>> 16), 2246822507) ^ Math.imul(first ^ (first >>> 13), 3266489909)
  return `${(second >>> 0).toString(36)}${(first >>> 0).toString(36)}`
}

interface StoredRecord {
  id: string
  copy: RecoveryCopy
  seq: number
  isListed: boolean
}

function storedRecords(node: string): StoredRecord[] {
  const prefix = `${listKey(node)}:`
  const records = Object.keys(localStorage).flatMap((stored) => {
    const id = stored.slice(prefix.length)
    const value =
      stored.startsWith(prefix) && !id.includes(':') ? localStorage.getItem(stored) : null
    const read = parsed(value)
    if (!isStored(read)) {
      return []
    }

    const { seq = 0, ...copy } = read
    return [{ id, copy, seq, isListed: false }]
  })
  const list = parsed(localStorage.getItem(listKey(node)))
  const listed = (Array.isArray(list) ? list.filter(isCopy) : []).map((copy) => ({
    id: `listed-${hashOf(copy)}`,
    copy,
    seq: 0,
    isListed: true,
  }))
  return [...records, ...listed].flatMap((record) => {
    if (localStorage.getItem(markKey(node, 'dismissed', record.id, record.copy)) !== null) {
      return []
    }

    const isMarked = localStorage.getItem(markKey(node, 'downloaded', record.id, record.copy))
    return [isMarked === null ? record : { ...record, copy: { ...record.copy, downloaded: true } }]
  })
}

export interface RecoveryEntry {
  id: string
  copy: RecoveryCopy
}

export function recoveryEntries(node: string): RecoveryEntry[] {
  try {
    const records = storedRecords(node).sort(
      (first, second) =>
        first.copy.savedAt.localeCompare(second.copy.savedAt) || first.seq - second.seq,
    )
    const entries = new Map<string, { ids: string[]; copy: RecoveryCopy }>()
    for (const record of records) {
      const slides = JSON.stringify(record.copy.slides)
      const same = entries.get(slides)
      entries.delete(slides)
      const sticky = same?.copy.sticky || record.copy.sticky
      const downloaded = same?.copy.downloaded || record.copy.downloaded ? { downloaded: true } : {}
      entries.set(slides, {
        ids: [...(same?.ids ?? []), `${record.id}@${record.copy.savedAt}`],
        copy: { ...record.copy, sticky, ...downloaded },
      })
    }

    return [...entries.values()].map(({ ids, copy }) => ({ id: ids.join(','), copy }))
  } catch {
    return []
  }
}

function isShown(entry: string, record: StoredRecord, slides: readonly unknown[]) {
  const shown = entry.split(',')
  return shown.includes(`${record.id}@${record.copy.savedAt}`) && holds(record.copy, slides)
}

export function readRecovery(node: string): RecoveryCopy[] {
  return recoveryEntries(node).map(({ copy }) => copy)
}

function holds(copy: RecoveryCopy, slides: readonly unknown[]) {
  return JSON.stringify(copy.slides) === JSON.stringify(slides)
}

export function keepRecovery(
  node: string,
  slides: readonly unknown[],
  { sticky = false, now = new Date() } = {},
): string {
  const own = recordKey(node, PAGE_LOAD)
  const ownCopy = storedRecords(node).find(({ id }) => id === PAGE_LOAD)?.copy
  const isOwnSame = !!ownCopy && holds(ownCopy, slides)
  const downloaded = sticky && isOwnSame && ownCopy.downloaded ? { downloaded: true } : {}
  const copy = { savedAt: now.toISOString(), slides: [...slides], sticky, ...downloaded }
  const id = sticky ? randomId() : PAGE_LOAD
  localStorage.setItem(recordKey(node, id), stored(copy))
  if (sticky && isOwnSame) {
    localStorage.removeItem(own)
  }

  return `${id}@${copy.savedAt}`
}

function stored(copy: RecoveryCopy) {
  return JSON.stringify({ ...copy, seq: ++writes })
}

export function discardRecovery(
  node: string,
  id: string,
  shown: Pick<RecoveryCopy, 'slides'>,
): void {
  for (const record of storedRecords(node)) {
    if (!isShown(id, record, shown.slides)) {
      continue
    }

    if (record.isListed || (record.id !== PAGE_LOAD && !record.copy.sticky)) {
      localStorage.setItem(markKey(node, 'dismissed', record.id, record.copy), '1')
    } else {
      localStorage.removeItem(recordKey(node, record.id))
    }
  }
}

export function newestRecovery(node: string): RecoveryEntry | undefined {
  return recoveryEntries(node).at(-1)
}

export function fileTitle(title: string): string {
  return title.replace(/[<>:"/\\|?*]/g, '').trim() || 'Presentation'
}

export function recoveryFile(copy: RecoveryCopy, title: string): File {
  const name = fileTitle(title)
  const body = JSON.stringify({ title, recoveredAt: copy.savedAt, slides: copy.slides }, null, 2)
  return new File([body], `${name} (recovered).json`, { type: 'application/json' })
}

export function saveThroughBrowser(file: File) {
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function downloadRecovery(node: string, title: string): 'none' | 'downloaded' | 'unmarked' {
  const entries = recoveryEntries(node)
  const entry = entries.findLast(({ copy }) => !copy.downloaded) ?? entries.at(-1)
  if (!entry) {
    return 'none'
  }

  saveThroughBrowser(recoveryFile(entry.copy, title))
  try {
    for (const record of storedRecords(node)) {
      if (isShown(entry.id, record, entry.copy.slides)) {
        localStorage.setItem(markKey(node, 'downloaded', record.id, record.copy), '1')
      }
    }
  } catch {
    return 'unmarked'
  }

  return 'downloaded'
}

export function downloadSlides(slides: readonly unknown[], title: string, now = new Date()): void {
  const copy = { savedAt: now.toISOString(), slides: [...slides], sticky: false }
  saveThroughBrowser(recoveryFile(copy, title))
}
