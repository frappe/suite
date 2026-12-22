import * as encoding from 'lib0/encoding'
import { applyAwarenessUpdate, Awareness, removeAwarenessStates } from 'y-protocols/awareness'
import * as yjs from 'yjs'

import {
  parseCaret,
  parseCaretBatch,
  parseDeparture,
  parseMember,
  type HeardCaret,
  type JoinAnswer,
} from './payloads'
import type { LiveSocket, Peer } from './types'

const SEND_MS = 50
const IDLE_MS = 300_000
const HIDDEN_IDLE_MS = 60_000
const HIDDEN_CARET_MS = 30_000
const INPUTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart']

export interface PresenceHooks {
  isOwnRoom(room: string): boolean
  appliedThrough(): number
  showsCaret(): boolean
  position(raw: unknown): object | null
  peerAhead(peerAppliedThrough: number): void
}

interface Member {
  user: string
  arrival: number | null
  rooms: Set<string>
  idleSince: number | null
  hiddenSince: number | null
}

type Clocked = [number, number, object]

interface OutgoingPresenceState {
  cursor: unknown
  at: number
  typed?: number
  following?: number
  idleFor?: number
  hiddenFor?: number
}

export class Presence {
  readonly awareness: Awareness
  private readonly members = new Map<number, Member>()
  private readonly listeners = new Set<() => void>()
  private pid = 0
  private arrival: number | null = null
  private joinedRooms: string[] = []
  private sendTimer: ReturnType<typeof setTimeout> | null = null
  private lastSentAt = 0
  private closed = false
  private lastInputAt = Date.now()
  private hiddenAt: number | null = null
  private isIdle = false
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private wakeTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly socket: LiveSocket,
    private readonly hooks: PresenceHooks,
  ) {
    const scratch = new yjs.Doc()
    scratch.clientID = 0
    this.awareness = new Awareness(scratch)
    this.awareness.on('update', this.onLocalUpdate)
    socket.on('suite_collab_presence', this.onCaretBatch)
    socket.on('suite_collab_presence_join', this.onJoin)
    socket.on('suite_collab_presence_gone', this.onGone)
    for (const input of INPUTS) {
      window.addEventListener(input, this.onInput, { capture: true, passive: true })
    }

    document.addEventListener('visibilitychange', this.onVisibilityChange)
    if (document.visibilityState === 'hidden') {
      this.hiddenAt = Date.now()
    }

    this.armIdleTimer()
  }

  get peers(): Peer[] {
    const now = Date.now()
    return [...this.members].map(([pid, member]): Peer => ({
      pid,
      user: member.user,
      arrival: member.arrival,
      idleSince: tabIdleSince(member, now),
    }))
  }

  get ownPid() {
    return this.pid
  }

  get ownArrival() {
    return this.arrival
  }

  onChange(listener: () => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  answered(answer: JoinAnswer | null, rooms: string[]) {
    if (!answer) {
      this.clear()
      return
    }

    this.pid = answer.pid
    this.arrival = answer.arrival
    this.joinedRooms = rooms.filter((room) => this.hooks.isOwnRoom(room))

    const previousPids = new Set(this.members.keys())
    this.members.clear()
    for (const entry of answer.roster) {
      this.addMember(entry)
    }

    const departed = [...previousPids].filter((pid) => !this.members.has(pid))
    this.removeCarets(departed)

    this.applyCarets(answer.carets)
    this.announce()
    this.notifyListeners()
  }

  clear() {
    this.joinedRooms = []
    this.removeCarets([...this.members.keys()])
    this.members.clear()
    this.notifyListeners()
  }

  close() {
    if (this.closed) return

    this.closed = true
    for (const timer of [this.sendTimer, this.idleTimer, this.wakeTimer]) {
      if (timer) {
        clearTimeout(timer)
      }
    }

    for (const input of INPUTS) {
      window.removeEventListener(input, this.onInput, { capture: true })
    }

    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    this.socket.off('suite_collab_presence', this.onCaretBatch)
    this.socket.off('suite_collab_presence_join', this.onJoin)
    this.socket.off('suite_collab_presence_gone', this.onGone)
    this.awareness.off('update', this.onLocalUpdate)
    this.awareness.destroy()
    this.listeners.clear()
  }

  private onCaretBatch = (heard: unknown) => {
    if (this.closed) return

    const batch = parseCaretBatch(heard)
    if (!batch || !this.hooks.isOwnRoom(batch.room)) return

    const room = batch.room
    const states = batch.states.map((state) => ({ ...state, room }))
    for (const state of states) {
      this.addMember(state)
    }

    this.applyCarets(states)
    this.notifyListeners()
  }

  private onJoin = (heard: unknown) => {
    if (this.closed || !this.addMember(heard)) return

    this.notifyListeners()
  }

  private onGone = (heard: unknown) => {
    const departure = parseDeparture(heard)
    if (this.closed || !departure) return

    const member = this.members.get(departure.pid)
    if (!member) return

    member.rooms.delete(departure.room)
    if (member.rooms.size) return

    this.members.delete(departure.pid)
    this.removeCarets([departure.pid])
    this.notifyListeners()
  }

  private addMember(entry: unknown) {
    const heardMember = parseMember(entry)
    const isOtherTab = heardMember?.pid !== this.pid
    if (!heardMember || !isOtherTab || !this.hooks.isOwnRoom(heardMember.room)) {
      return false
    }

    const { room, pid, user, arrival } = heardMember
    const member: Member = this.members.get(pid) ?? {
      user,
      arrival,
      rooms: new Set<string>(),
      idleSince: null,
      hiddenSince: null,
    }
    member.arrival ??= arrival
    member.rooms.add(room)
    this.members.set(pid, member)
    return true
  }

  private acceptCaret(caret: HeardCaret, now: number): Clocked | null {
    const { pid, clock, cursor, typed, following, at, idleFor, hiddenFor } = caret
    const member = this.members.get(pid)
    if (!member) {
      return null
    }

    if (at !== null) {
      this.hooks.peerAhead(at)
    }

    member.idleSince = startOf(idleFor, now)
    member.hiddenSince = startOf(hiddenFor, now)
    if (caretLapsed(member, now)) {
      this.removeCarets([pid])
      return null
    }

    const user = { id: member.user }
    const shown = {
      user,
      cursor: this.hooks.position(cursor),
      typed,
      following,
    }
    return [pid, clock, shown]
  }

  private applyCarets(states: object[]) {
    const accepted: Clocked[] = []
    const carets = states.flatMap((state) => {
      const caret = parseCaret(state)
      return caret ? [caret] : []
    })
    const now = Date.now()
    for (const caret of carets) {
      const clocked = this.acceptCaret(caret, now)
      if (clocked) {
        accepted.push(clocked)
      }
    }

    this.wakeWhenHiddenTurnsIdle()
    if (!accepted.length) return

    const update = encodeStates(accepted)
    applyAwarenessUpdate(this.awareness, update, 'remote')
  }

  private wakeWhenHiddenTurnsIdle() {
    if (this.wakeTimer) {
      clearTimeout(this.wakeTimer)
      this.wakeTimer = null
    }

    const now = Date.now()
    const turns = [...this.members.values()]
      .map(({ hiddenSince }) => hiddenSince ?? -Infinity)
      .flatMap((since) => [since + HIDDEN_CARET_MS, since + HIDDEN_IDLE_MS])
      .filter((turnsAt) => turnsAt > now)
    if (!turns.length) return

    const wake = () => {
      this.wakeTimer = null
      const lapsed = [...this.members].flatMap(([pid, member]) =>
        caretLapsed(member, Date.now()) ? [pid] : [],
      )
      this.removeCarets(lapsed)
      this.wakeWhenHiddenTurnsIdle()
      this.notifyListeners()
    }

    this.wakeTimer = setTimeout(wake, Math.min(...turns) - now)
  }

  private removeCarets(pids: number[]) {
    const shownPids = pids.filter((pid) => this.awareness.getStates().has(pid))
    if (shownPids.length) {
      removeAwarenessStates(this.awareness, shownPids, 'remote')
    }
  }

  private onLocalUpdate = (_: unknown, origin: unknown) => {
    if (origin !== 'local' || this.closed || this.sendTimer) return

    const sendNow = () => {
      this.sendTimer = null
      this.sendCaret()
    }

    const wait = Math.max(0, this.lastSentAt + SEND_MS - Date.now())
    this.sendTimer = setTimeout(sendNow, wait)
  }

  private sendCaret() {
    if (!this.hooks.showsCaret() || document.visibilityState !== 'visible') return

    this.sendState()
  }

  private announce() {
    if (this.isIdle || this.hiddenAt !== null) {
      this.sendState()
      return
    }

    this.sendCaret()
  }

  private sendState() {
    if (this.closed || !this.joinedRooms.length) return

    const local = this.awareness.getLocalState()
    const now = Date.now()
    this.lastSentAt = now
    const cursor = this.hooks.showsCaret() ? (local?.cursor ?? null) : null
    const idleFor = durationSince(this.idleStart, now)
    const hiddenFor = durationSince(this.hiddenAt, now)
    const state: OutgoingPresenceState = { cursor, at: this.hooks.appliedThrough() }
    if (typeof local?.typed === 'number' && local.typed) state.typed = local.typed
    if (Number.isSafeInteger(local?.following)) state.following = local?.following
    if (idleFor !== null) state.idleFor = idleFor
    if (hiddenFor !== null) state.hiddenFor = hiddenFor
    this.socket.emit('suite_collab_presence', { rooms: this.joinedRooms, state })
  }

  private get idleStart() {
    if (!this.isIdle) {
      return null
    }

    return this.lastInputAt
  }

  private onInput = () => {
    this.lastInputAt = Date.now()
    if (!this.isIdle) return

    this.isIdle = false
    this.armIdleTimer()
    this.sendState()
  }

  private armIdleTimer() {
    const wait = this.lastInputAt + IDLE_MS - Date.now()
    this.idleTimer = setTimeout(this.onIdleCheck, Math.max(0, wait))
  }

  private onIdleCheck = () => {
    this.idleTimer = null
    if (Date.now() - this.lastInputAt < IDLE_MS) {
      this.armIdleTimer()
      return
    }

    this.isIdle = true
    this.sendState()
  }

  private onVisibilityChange = () => {
    const isHidden = document.visibilityState === 'hidden'
    if (isHidden === (this.hiddenAt !== null)) return

    this.hiddenAt = null
    if (isHidden) {
      this.hiddenAt = Date.now()
    }

    this.sendState()
  }

  private notifyListeners() {
    for (const listener of this.listeners) {
      listener()
    }
  }
}

function tabIdleSince({ idleSince, hiddenSince }: Member, now: number) {
  const starts = [idleSince]
  if (hiddenSince !== null && now - hiddenSince >= HIDDEN_IDLE_MS) {
    starts.push(hiddenSince)
  }

  const known = starts.filter((start): start is number => start !== null)
  if (!known.length) {
    return null
  }

  return Math.min(...known)
}

function caretLapsed({ hiddenSince }: Member, now: number) {
  return hiddenSince !== null && now - hiddenSince >= HIDDEN_CARET_MS
}

function startOf(duration: number | null, now: number) {
  if (duration === null) {
    return null
  }

  return now - duration
}

function durationSince(start: number | null, now: number) {
  if (start === null) {
    return null
  }

  return now - start
}

function encodeStates(accepted: Clocked[]) {
  const encoder = encoding.createEncoder()
  encoding.writeVarUint(encoder, accepted.length)
  for (const [pid, clock, state] of accepted) {
    encoding.writeVarUint(encoder, pid)
    encoding.writeVarUint(encoder, clock)
    encoding.writeVarString(encoder, JSON.stringify(state))
  }

  return encoding.toUint8Array(encoder)
}
