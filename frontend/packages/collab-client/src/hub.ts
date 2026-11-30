import { parseJoinAnswer, type JoinAnswer } from './payloads'
import type { LiveSocket } from './types'

const ROOMS_MAX = 8

export interface HubMember {
  currentKeys(): string[]
  connected(): void
  dropped(): void
  answered(answer: JoinAnswer | null, rooms: string[]): void
}

export class Hub {
  private static hubs = new WeakMap<LiveSocket, Hub>()
  readonly members = new Set<HubMember>()
  private roomSetVersion = 0
  private isOverCap = false

  static forSocket(socket: LiveSocket) {
    let hub = Hub.hubs.get(socket)
    if (!hub) {
      hub = new Hub(socket)
      Hub.hubs.set(socket, hub)
    }

    return hub
  }

  private constructor(private readonly socket: LiveSocket) {
    const connected = () => {
      for (const member of this.members) {
        member.connected()
      }

      this.sendRoomSet()
    }

    const dropped = () => {
      this.roomSetVersion++
      for (const member of this.members) {
        member.dropped()
      }
    }

    socket.on('connect', connected)
    socket.on('disconnect', dropped)
  }

  sendRoomSet() {
    const keys = [...this.members].flatMap((member) => member.currentKeys())
    const uniqueKeys = [...new Set(keys)]
    const isOverCap = uniqueKeys.length > ROOMS_MAX
    if (isOverCap && !this.isOverCap) {
      console.warn(`collab: ${uniqueKeys.length} rooms on one socket, only ${ROOMS_MAX} joined`)
    }

    this.isOverCap = isOverCap

    const rooms = uniqueKeys.slice(0, ROOMS_MAX)
    const version = ++this.roomSetVersion
    if (!this.socket.connected) return

    const answered = (rawAnswer: unknown) => {
      if (version !== this.roomSetVersion) return

      const answer = parseJoinAnswer(rawAnswer)
      for (const member of this.members) {
        member.answered(answer, rooms)
      }
    }

    this.socket.emit('suite_collab_rooms', { rooms }, answered)
  }

  leave(member: HubMember) {
    this.members.delete(member)
    this.sendRoomSet()
  }
}

function roomsMember(currentKeys: () => string[]): HubMember {
  return { currentKeys, connected: () => {}, dropped: () => {}, answered: () => {} }
}

export function watchRooms(
  socket: LiveSocket,
  keys: string[],
  event: string,
  onTold: (message: unknown) => void,
) {
  const hub = Hub.forSocket(socket)
  let currentKeys = keys
  const member = roomsMember(() => currentKeys)
  socket.on(event, onTold)
  hub.members.add(member)
  hub.sendRoomSet()

  return {
    setKeys(nextKeys: string[]) {
      currentKeys = nextKeys
      hub.sendRoomSet()
    },
    stop() {
      socket.off(event, onTold)
      hub.leave(member)
    },
  }
}
