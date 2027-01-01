import { PRESENCE_TOAST_MAX_PARTICIPANTS } from '../utils/presenceNotifier'

const BUSY_MEETING_PARTICIPANTS = PRESENCE_TOAST_MAX_PARTICIPANTS
const ROUTINE_GAP_MS = 10_000
const OVERLAP_GAP_MS = 1500
const CHAT_QUIET_MS = 60_000
const LOBBY_GAP_MS = 10_000
const LOBBY_REFRESH_MS = 2000
const BUSY_GAP_MS = 60_000

type RoutineChime = 'chat' | 'hand' | 'join'
type ImportantChime = 'lobby' | 'admitted' | 'recordingOn' | 'recordingOff'
export type Chime = RoutineChime | ImportantChime

export interface MeetingSituation {
  state: 'preview' | 'connecting' | 'waiting' | 'joined' | 'conflict' | 'closed'
  recovering: boolean
  participants: number
  company: readonly string[]
  presenting: boolean
  managing: boolean
  waiting: readonly string[]
  recording: boolean
}

interface MeetingChimesOptions {
  play: (chime: Chime) => void
  isEnabled: (chime: Chime) => boolean
}

export function createMeetingChimes({ play, isEnabled }: MeetingChimesOptions) {
  let known: MeetingSituation | null = null
  let wasWaiting = false
  let isAlone = false
  let lastPlayedAt = Number.NEGATIVE_INFINITY
  let lastRoutineAt = Number.NEGATIVE_INFINITY
  let lastHandAt = Number.NEGATIVE_INFINITY
  let lastChatAt = Number.NEGATIVE_INFINITY
  let lastLobbyAt = Number.NEGATIVE_INFINITY
  let reconnectedAt = Number.NEGATIVE_INFINITY
  const unannounced = new Set<string>()
  let lobbyTimer: ReturnType<typeof setTimeout> | undefined

  const isBusy = () => !known?.participants || known.participants > BUSY_MEETING_PARTICIPANTS

  function ringImportant(chime: ImportantChime) {
    if (!isEnabled(chime)) return
    lastPlayedAt = Date.now()
    play(chime)
  }

  function ringRoutine(chime: RoutineChime) {
    const now = Date.now()
    if (!document.hidden || !isEnabled(chime)) return false
    if (now - lastRoutineAt < ROUTINE_GAP_MS || now - lastPlayedAt < OVERLAP_GAP_MS) return false
    lastRoutineAt = now
    lastPlayedAt = now
    play(chime)
    return true
  }

  function checkLobby() {
    clearTimeout(lobbyTimer)
    if (!known || known.recovering) return
    const waiting = known.managing ? known.waiting : []
    for (const id of unannounced) if (!waiting.includes(id)) unannounced.delete(id)
    if (!unannounced.size) return

    const allowedAt = lastLobbyAt + (isBusy() ? BUSY_GAP_MS : LOBBY_GAP_MS)
    const remaining = Math.max(allowedAt, reconnectedAt + LOBBY_REFRESH_MS) - Date.now()
    if (remaining > 0) {
      lobbyTimer = setTimeout(checkLobby, remaining)
      return
    }
    unannounced.clear()
    lastLobbyAt = Date.now()
    ringImportant('lobby')
  }

  function updateLobby(previous: MeetingSituation | null, next: MeetingSituation) {
    const seen = previous?.managing ? previous.waiting : []
    for (const id of next.managing ? next.waiting : []) if (!seen.includes(id)) unannounced.add(id)
    checkLobby()
  }

  function updateCompany({ participants, company, presenting }: MeetingSituation) {
    if (!participants) return
    const wasAlone = isAlone
    isAlone = !company.length
    if (wasAlone && !isAlone && !presenting) ringRoutine('join')
  }

  function leave() {
    known = null
    isAlone = false
    unannounced.clear()
    clearTimeout(lobbyTimer)
  }

  return {
    update(next: MeetingSituation) {
      if (next.state !== 'joined') {
        if (next.state === 'waiting') wasWaiting = true
        else if (next.state !== 'connecting') wasWaiting = false
        leave()
        return
      }
      if (wasWaiting) ringImportant('admitted')
      wasWaiting = false
      if (next.recovering) {
        known = { ...(known ?? next), recovering: true }
        isAlone = false
        checkLobby()
        return
      }
      const previous = known
      known = next
      if (previous?.recovering) reconnectedAt = Date.now()
      updateLobby(previous, next)
      if (
        document.hidden &&
        previous &&
        !previous.recovering &&
        next.recording !== previous.recording
      )
        ringImportant(next.recording ? 'recordingOn' : 'recordingOff')
      updateCompany(next)
    },
    chatArrived() {
      const now = Date.now()
      const isNewConversation = now - lastChatAt >= CHAT_QUIET_MS
      if (isNewConversation && (known?.presenting || isBusy() || !ringRoutine('chat'))) return
      lastChatAt = now
    },
    handRaised() {
      if (!known?.managing && !known?.presenting) return
      const now = Date.now()
      if (isBusy() && now - lastHandAt < BUSY_GAP_MS) return
      if (ringRoutine('hand')) lastHandAt = now
    },
    dispose: leave,
  }
}
