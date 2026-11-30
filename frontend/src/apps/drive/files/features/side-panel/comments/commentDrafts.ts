export interface CommentDraft {
  clientId: string
  anchor: string
  text: string
  isSent: boolean
}

const PREFIX = 'suite:writer-comment-drafts:'

export function readDrafts(user: string, node: string): CommentDraft[] {
  const key = keyOf(user, node)
  const sent = readKept(true, key) ?? []
  const unsent = (readKept(false, key) ?? []).filter(
    (draft) => !sent.some((other) => other.clientId === draft.clientId),
  )
  return [...sent, ...unsent]
}

export function isDiscarded(user: string, node: string, clientId: string) {
  const key = keyOf(user, node)
  const [sent, unsent] = [readKept(true, key), readKept(false, key)]
  if (!sent || !unsent) {
    return false
  }

  return ![...sent, ...unsent].some((draft) => draft.clientId === clientId)
}

function readKept(isSent: boolean, key: string) {
  try {
    return parseDrafts(storeFor(isSent).getItem(key))
  } catch {
    return null
  }
}

export function removedElsewhere(user: string, node: string, event: StorageEvent) {
  if (event.key !== keyOf(user, node)) {
    return new Set<string>()
  }

  const left = new Set(parseDrafts(event.newValue).map((draft) => draft.clientId))
  const before = parseDrafts(event.oldValue).map((draft) => draft.clientId)
  return new Set(before.filter((clientId) => !left.has(clientId)))
}

function parseDrafts(value: string | null): CommentDraft[] {
  let stored: unknown
  try {
    stored = JSON.parse(value ?? '[]')
  } catch {
    return []
  }

  if (!Array.isArray(stored)) {
    return []
  }

  return stored.filter(isDraft).map((draft) => ({ ...draft, isSent: draft.isSent === true }))
}

export function keepDraft(user: string, node: string, draft: CommentDraft) {
  const key = keyOf(user, node)
  if (replaceIn(draft.isSent, key, draft)) {
    removeFrom(!draft.isSent, key, draft.clientId)
  }
}

export function dropDraft(user: string, node: string, clientId: string) {
  const key = keyOf(user, node)
  removeFrom(true, key, clientId)
  removeFrom(false, key, clientId)
}

function replaceIn(isSent: boolean, key: string, draft: CommentDraft) {
  const kept = readKept(isSent, key) ?? []
  const others = kept.filter((other) => other.clientId !== draft.clientId)
  return writeDrafts(isSent, key, [...others, draft])
}

function removeFrom(isSent: boolean, key: string, clientId: string) {
  const left = (readKept(isSent, key) ?? []).filter((draft) => draft.clientId !== clientId)
  writeDrafts(isSent, key, left)
}

function writeDrafts(isSent: boolean, key: string, drafts: CommentDraft[]) {
  try {
    if (drafts.length) {
      storeFor(isSent).setItem(key, JSON.stringify(drafts))
    } else {
      storeFor(isSent).removeItem(key)
    }

    return true
  } catch {
    return false
  }
}

function storeFor(isSent: boolean) {
  return isSent ? localStorage : sessionStorage
}

function keyOf(user: string, node: string) {
  return `${PREFIX}${user}:${node}`
}

interface StoredCommentDraft extends Omit<CommentDraft, 'isSent'> {
  isSent?: unknown
}

function isDraft(value: unknown): value is StoredCommentDraft {
  if (
    !value ||
    typeof value !== 'object' ||
    !('clientId' in value) ||
    !('anchor' in value) ||
    !('text' in value)
  )
    return false
  const draft = value
  return (
    typeof draft.clientId === 'string' &&
    typeof draft.anchor === 'string' &&
    typeof draft.text === 'string'
  )
}
