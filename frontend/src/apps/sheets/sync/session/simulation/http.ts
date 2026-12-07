import type { SavedCopy } from '../../copy'
import type { SyncAnswer, SyncRequest } from '../types'
import type { Push, TestServer } from './server'

const PAGE = 30
const ROOMS = { epoch: 0, keys: ['room'], epoch_seconds: 150, server_time: 0 }

export function jsonAnswer(status: number, body: unknown): SyncAnswer {
  return { status, bytes: new TextEncoder().encode(JSON.stringify(body)) }
}

export function answerRequest(
  request: SyncRequest,
  server: TestServer,
  copies: ReadonlyMap<number, SavedCopy>,
  push: (push: Push) => ReturnType<TestServer['push']> = (sent) => server.push(sent),
): SyncAnswer {
  const { epoch, head, lineage, apply } = server
  const place = { state: 'live', lineage, epoch, apply, head, rooms: ROOMS }
  if (request.address === 'open') {
    const copy = Math.max(...copies.keys())
    const changes = server.changes(copy).slice(0, PAGE)
    return jsonAnswer(200, { ...place, copy, can_write: true, changes })
  }
  if (request.address === 'pull') {
    const after = request.after ?? 0
    if (after < server.trimmed || after > head) return jsonAnswer(200, { state: 'rebuild' })
    return jsonAnswer(200, { ...place, changes: server.changes(after).slice(0, PAGE) })
  }
  if (request.address === 'copy') {
    const copy = copies.get(request.rev ?? 0)
    return copy ? jsonAnswer(200, { files: 1, ...copy }) : jsonAnswer(404, { collab: 'not_found' })
  }
  const body = JSON.parse(new TextDecoder().decode(request.body))
  if (request.address === 'session') return jsonAnswer(200, { browser: server.session(body.sid) })
  return jsonAnswer(200, push(body))
}
