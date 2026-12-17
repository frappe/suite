import type * as Y from 'yjs'

import type { Peer, RoomPresence } from '@/platform/collab'
import { GUEST_USER, personKey, roomColours, type PeerColour } from '@/platform/collab/colours'
import { personIdleSince } from '@/platform/collab/peers'

import { readSavedSelection, selectionFromIds, selectionToIds, type Selection } from './selection'

export interface PeerView {
  sheet: string
  row: number
  col: number
  lastRow: number
  lastCol: number
}

export interface PresentUser {
  user: string
  pid: number
  full_name: string
  first_name: string
  colour: PeerColour
  idleSince: number | null
  sub_sheet: string | null
  cell: { row: number; col: number } | null
  view: PeerView | null
}

export interface RemoteCursor {
  row: number
  col: number
  range: { r0: number; c0: number; r1: number; c1: number }
  subSheet: string
  colour: PeerColour
  label: string | null
  labelPeers: string[]
  moveKey: string
  idle: boolean
}

export interface Person {
  fullName: string
}

function nameOf(user: string, pid: number, person: (user: string) => Person): Person {
  if (user === GUEST_USER) {
    return { fullName: `Guest ${pid.toString(36).slice(-4).toUpperCase()}` }
  }
  return person(user)
}

const LABEL_CHARS = 20

function labelText(names: string[]): string {
  const shown = names.slice(0, 2)
  for (const name of names.slice(2)) {
    if ([...shown, name].join(', ').length > LABEL_CHARS) break
    shown.push(name)
  }
  const rest = names.length - shown.length
  return shown.join(', ') + (rest ? ` +${rest}` : '')
}
interface ReadPresenceResult {
  users: PresentUser[]
  cursors: Map<string, RemoteCursor>
  followers: number
}

export function readPresence(
  presence: Pick<RoomPresence, 'peers' | 'ownPid' | 'ownArrival' | 'awareness'>,
  doc: Y.Doc,
  me: string,
  person: (user: string) => Person,
): ReadPresenceResult {
  const states: Map<
    number,
    { cursor?: unknown; typed?: unknown; view?: unknown; following?: unknown }
  > = presence.awareness.getStates()
  return peopleHere(
    presence,
    me,
    person,
    ({ pid }) => {
      const state = states.get(pid)
      const saved = readSavedSelection(state?.cursor)
      const selection = selectionFromIds(doc, saved)
      return selection && { selection, moveKey: JSON.stringify([saved, state?.typed ?? null]) }
    },
    ({ pid }) => {
      const state = states.get(pid)
      return {
        view: selectionFromIds(doc, readSavedSelection(state?.view)),
        following: readFollowing(state?.following),
      }
    },
  )
}

function readFollowing(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isSafeInteger(raw) ? raw : null
}

interface PeerPlace {
  selection: Selection
  moveKey: string
}

interface PeerFollow {
  view: Selection | null
  following: number | null
}

export function peopleHere<Here extends Peer>(
  presence: { readonly peers: readonly Here[]; ownPid: number; ownArrival: number | null },
  me: string,
  person: (user: string) => Person,
  placeOf: (peer: Here) => PeerPlace | null,
  followOf: (peer: Here) => PeerFollow,
): ReadPresenceResult {
  const own: Peer = {
    pid: presence.ownPid,
    user: me,
    arrival: presence.ownArrival,
    idleSince: null,
  }
  const peers = [...presence.peers]
  const colours = roomColours(peers, own)
  const users: PresentUser[] = []
  const cursors = new Map<string, RemoteCursor>()
  const cells = new Map<
    string,
    { labelled: RemoteCursor; names: Map<string, string>; peers: string[] }
  >()
  const seen = new Set<string>()
  let followers = 0
  for (const peer of peers) {
    const { view, following } = followOf(peer)
    if (following === presence.ownPid && peer.pid !== presence.ownPid) followers++
    if (peer.user === me && me !== GUEST_USER) continue
    const { fullName } = nameOf(peer.user, peer.pid, person)
    const first = fullName.trim().split(/\s+/)[0] || fullName
    const colour = colours.get(peer.pid)!
    const key = personKey(peer.user, peer.pid)
    const idleSince = personIdleSince(peers, peer.pid)
    const place = placeOf(peer)
    const sel = place?.selection
    if (sel) {
      const pid = String(peer.pid)
      const cursor: RemoteCursor = {
        row: sel.r0,
        col: sel.c0,
        range: { r0: sel.r0, c0: sel.c0, r1: sel.r1, c1: sel.c1 },
        subSheet: sel.sheet,
        colour,
        label: null,
        labelPeers: [],
        moveKey: place.moveKey,
        idle: idleSince !== null,
      }
      cursors.set(pid, cursor)
      const name = peer.user === GUEST_USER ? fullName : first
      const cell = JSON.stringify([sel.sheet, sel.r0, sel.c0])
      const onCell = cells.get(cell)
      if (!onCell) {
        cells.set(cell, { labelled: cursor, names: new Map([[key, name]]), peers: [pid] })
      } else {
        onCell.peers.push(pid)
        if (!onCell.names.has(key)) onCell.names.set(key, name)
      }
    }
    if (seen.has(key)) continue
    seen.add(key)
    users.push({
      user: key,
      pid: peer.pid,
      full_name: fullName,
      first_name: first,
      colour,
      idleSince,
      sub_sheet: sel?.sheet ?? null,
      cell: sel ? { row: sel.r0, col: sel.c0 } : null,
      view: view && {
        sheet: view.sheet,
        row: view.r0,
        col: view.c0,
        lastRow: view.r1,
        lastCol: view.c1,
      },
    })
  }
  for (const { labelled, names, peers } of cells.values()) {
    labelled.label = labelText([...names.values()])
    labelled.labelPeers = peers
  }
  return { users, cursors, followers }
}

export function sendTyping(presence: Pick<RoomPresence, 'awareness'>): void {
  const typed = Number(presence.awareness.getLocalState()?.typed ?? 0)
  presence.awareness.setLocalStateField('typed', typed + 1)
}

export function sendSelection(
  presence: Pick<RoomPresence, 'awareness'>,
  doc: Y.Doc,
  sel: Selection | null,
): void {
  presence.awareness.setLocalStateField('cursor', selectionToIds(doc, sel))
}

export function sendView(
  presence: Pick<RoomPresence, 'awareness'>,
  doc: Y.Doc,
  view: Selection | null,
): void {
  presence.awareness.setLocalStateField('view', selectionToIds(doc, view))
}

export function sendFollowing(presence: Pick<RoomPresence, 'awareness'>, pid: number | null): void {
  presence.awareness.setLocalStateField('following', pid)
}
