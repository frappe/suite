import * as yjs from 'yjs'

import { classifyRefusal, type AccessRoom } from './access'
import { planAdoption, type Step } from './adoption'
import { HTTP_OK, readReply } from './answers'
import type { Device } from './device'
import { holdLock } from './locks'
import { ADOPT, APPLIED_UPDATE, MERGED_UPDATE } from './origins'
import { Outbox } from './outbox'
import type { StoredEntry, StoredSession } from './store'
import type { Answer, Claim } from './types'

export interface LeftoverRoom extends AccessRoom {
  readonly doc: yjs.Doc
  readonly device: Device | null
  readonly lineage: string
  readonly bound: boolean
  readonly closed: boolean
  readonly stopReason: string | null
  readonly restoreRev: number
  readonly committed: ReadonlyMap<number, number>
  unclaimed: ReadonlySet<string>
  readonly outboxes: Outbox[]
  readonly ownClients: Set<number>
  readonly sender: { scheduleSend(): void }
  lockName(sid: string): string
  onUnreachable(): void
  onUnsentChanged(): void
}

export function lostReason(verdict: string) {
  return verdict === 'clash' ? 'id_clash' : verdict
}

export async function claimClientId(room: LeftoverRoom, box: Outbox): Promise<string | null> {
  const claim: Claim = { cid: box.cid, lineage: room.lineage }
  let answer: Answer
  try {
    answer = await room.options.endpoints.session(box.sid, claim)
  } catch {
    room.onUnreachable()
    return null
  }

  const reply = readReply(answer)
  if (reply.status === HTTP_OK && typeof reply.claim === 'string') {
    if (reply.claim === 'ok') {
      await bindOnDevice(room, box)
    }

    return reply.claim
  }

  const blocked = classifyRefusal(room, reply, 'lost_edit')
  if (blocked) {
    return null
  }

  return reply.collab ?? null
}

async function bindOnDevice(room: LeftoverRoom, box: Outbox) {
  if (!room.device) {
    return
  }

  const session = { doc: room.device.doc, sid: box.sid, lineage: room.lineage, cid: box.cid }
  await room.device.saveSession({ ...session, bound: true })
}

async function readableState(device: Device, lineage: string, entries: StoredEntry[]) {
  const copy = await device.copy()
  const updates = entries.map((entry) => entry.bytes)
  if (copy?.lineage !== lineage) {
    return yjs.mergeUpdates(updates)
  }

  return yjs.mergeUpdates([copy.bytes, ...updates])
}

class Pass {
  readonly left = new Set<string>()
  readonly unanswered = new Set<string>()
  readonly refused: RefusedChain[] = []

  constructor(private readonly only?: ReadonlySet<string>) {}

  isOutside(sids: string[]) {
    const only = this.only
    return !!only && sids.some((sid) => !only.has(sid))
  }

  leave(into: Set<string>, sids: string[]) {
    for (const sid of sids) {
      into.add(sid)
    }

    return true
  }
}

function releaseAll(releases: (() => void)[]) {
  for (const release of releases) {
    release()
  }
}

interface RefusedChain {
  reason: string
  lineage: string
  sids: string[]
  releases: (() => void)[]
}

const AWAITS_CLAIM = 'awaits_claim'

export async function adoptLeftovers(room: LeftoverRoom, only?: ReadonlySet<string>) {
  const device = room.device
  if (!device || room.stopReason || !room.writable) return

  const sessions = await device.sessions()
  const leftovers = await Promise.all(
    sessions.map(async (session) => ({ session, entries: await device.entries(session.sid) })),
  )
  const pass = new Pass(only)
  let isOpen = true
  for (const step of planAdoption(leftovers, room.committed)) {
    isOpen = await takeStep(room, device, pass, step)
    if (!isOpen) break
  }

  isOpen = await keepRefused(room, device, pass)
  room.unclaimed = pass.unanswered
  if (!isOpen) return

  room.onUnsentChanged()
  if (room.unsent && room.bound) {
    room.sender.scheduleSend()
  }
}

async function takeStep(room: LeftoverRoom, device: Device, pass: Pass, step: Step) {
  const sids = step.leftovers.map((leftover) => leftover.session.sid)
  const needs = [...step.needs]
  if (room.outboxes.some((box) => sids.includes(box.sid))) {
    return true
  }

  if (pass.isOutside(sids)) {
    return pass.leave(pass.left, sids)
  }

  const chains = pass.refused.filter((chain) => chain.sids.some((sid) => step.needs.has(sid)))
  if (chains.length || sids.length > 1) {
    return keepWith(room, pass, step, chains)
  }

  if (needs.some((sid) => pass.unanswered.has(sid))) {
    return pass.leave(pass.unanswered, sids)
  }

  if (needs.some((sid) => pass.left.has(sid))) {
    return pass.leave(pass.left, sids)
  }

  return adoptSession(room, device, pass, step.leftovers[0].session)
}

async function holdLocks(room: LeftoverRoom, sids: string[]) {
  const releases: (() => void)[] = []
  for (const sid of sids) {
    const release = await holdLock(room.lockName(sid))
    if (!release) {
      releaseAll(releases)
      return null
    }

    releases.push(release)
  }

  return releases
}

async function keepWith(room: LeftoverRoom, pass: Pass, step: Step, chains: RefusedChain[]) {
  const sids = step.leftovers.map((leftover) => leftover.session.sid)
  const releases = await holdLocks(room, sids)
  if (!releases) {
    return pass.leave(pass.left, sids)
  }

  if (room.closed || !room.writable) {
    releaseAll(releases)
    return false
  }

  joinChains(pass, step, chains, releases)
  return true
}

function joinChains(pass: Pass, step: Step, chains: RefusedChain[], releases: (() => void)[]) {
  const sids = step.leftovers.map((leftover) => leftover.session.sid)
  const [into, ...merged] = chains
  if (!into) {
    const lineage = step.leftovers[0].session.lineage
    pass.refused.push({ reason: 'missing_dep', lineage, sids, releases })
    return
  }

  for (const chain of merged) {
    into.sids.push(...chain.sids)
    into.releases.push(...chain.releases)
    pass.refused.splice(pass.refused.indexOf(chain), 1)
  }

  into.sids.push(...sids)
  into.releases.push(...releases)
}

async function adoptSession(
  room: LeftoverRoom,
  device: Device,
  pass: Pass,
  session: StoredSession,
) {
  const release = await holdLock(room.lockName(session.sid))
  if (!release) {
    pass.left.add(session.sid)
    return true
  }

  if (room.closed || !room.writable) {
    release()
    return false
  }

  const entries = await device.entries(session.sid)
  if (!entries.length) {
    await device.release(session.sid)
    release()
    return true
  }

  return takeOver(room, pass, session, release, entries)
}

function adoptBox(room: LeftoverRoom, box: Outbox) {
  const pending = box.pending.map((entry) => entry.bytes)
  const merged = yjs.mergeUpdates(pending)
  room.ownClients.add(box.cid)
  room.doc.transact((transaction) => {
    transaction.meta.set(APPLIED_UPDATE, pending)
    transaction.meta.set(MERGED_UPDATE, merged)
    yjs.applyUpdate(room.doc, merged, ADOPT)
  }, ADOPT)
  room.outboxes.splice(-1, 0, box)
}

async function takeOver(
  room: LeftoverRoom,
  pass: Pass,
  session: StoredSession,
  release: () => void,
  entries: StoredEntry[],
) {
  const box = new Outbox(session.sid, session.cid, release, true, entries)
  const claimVerdict = await claimVerdictOf(room, session, box)
  if (room.closed || !room.writable) {
    release()
    return false
  }

  if (claimVerdict === null) {
    release()
    pass.unanswered.add(session.sid)
    return true
  }

  if (claimVerdict !== 'ok' && claimVerdict !== AWAITS_CLAIM) {
    const sids = [session.sid]
    pass.refused.push({ reason: claimVerdict, lineage: session.lineage, sids, releases: [release] })
    return true
  }

  box.awaitsClaim = claimVerdict === AWAITS_CLAIM
  adoptBox(room, box)
  return true
}

async function claimVerdictOf(room: LeftoverRoom, session: StoredSession, box: Outbox) {
  if (session.lineage !== room.lineage) {
    return 'lineage'
  }

  if (box.isStaleAfter(room.restoreRev)) {
    return 'restored'
  }

  if (session.bound) {
    return 'ok'
  }

  if (!room.bound) {
    return AWAITS_CLAIM
  }

  return claimClientId(room, box)
}

async function keepRefused(room: LeftoverRoom, device: Device, pass: Pass) {
  const isOpen = !room.closed && room.writable
  for (const chain of pass.refused) {
    if (isOpen) {
      const entries = await Promise.all(chain.sids.map((sid) => device.entries(sid)))
      const state = await readableState(device, chain.lineage, entries.flat())
      await device.recover(chain.sids, lostReason(chain.reason), [], state)
    }

    releaseAll(chain.releases)
  }

  return isOpen
}
