import type { Socket } from 'socket.io-client'
import { onScopeDispose } from 'vue'

import { createSiteSocket } from '@/realtime'

let socket: Socket | null = null
let holders = 0

export function useCalendarSocket(): Socket {
  socket ??= createSiteSocket()
  holders += 1
  onScopeDispose(() => {
    holders -= 1
    if (holders > 0) return
    socket?.disconnect()
    socket = null
  })
  return socket
}
