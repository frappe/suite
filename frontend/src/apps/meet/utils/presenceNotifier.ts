import { translate as __ } from '@/platform/translation'

export const PRESENCE_TOAST_MAX_PARTICIPANTS = 15
export const PRESENCE_TOAST_DURATION_MS = 4000
const COLLECT_MS = 2000
const GROUP_MAX_AGE_MS = 10_000
const REJOIN_GRACE_MS = 10_000

type PresenceKind = 'join' | 'leave'

interface PresencePerson {
  id: string
  name: string
  avatar?: string | null
}

interface PresenceToast {
  id: string
  message: string
  description?: string
  person: PresencePerson
}

interface PresenceNotifierOptions {
  sink: { show(toast: PresenceToast): void; dismiss(id: string): void }
  participantCount: () => number
  isEnabled: () => boolean
  isPresenting: () => boolean
}

interface ShownGroup {
  id: string
  joined: PresencePerson[]
  left: PresencePerson[]
  openedAt: number
  lastAt: number
}

function summarize(kind: PresenceKind, people: readonly PresencePerson[]): string {
  const [first, second] = people
  if (kind === 'join') {
    if (people.length === 1) return __('{0} joined the meeting', [first.name])
    if (people.length === 2) return __('{0} and {1} joined the meeting', [first.name, second.name])
    return __('{0} and {1} others joined the meeting', [first.name, people.length - 1])
  }
  if (people.length === 1) return __('{0} left the meeting', [first.name])
  if (people.length === 2) return __('{0} and {1} left the meeting', [first.name, second.name])
  return __('{0} and {1} others left the meeting', [first.name, people.length - 1])
}

export function createPresenceNotifier(options: PresenceNotifierOptions) {
  const { sink, participantCount, isEnabled, isPresenting } = options
  const pending = new Map<string, { kind: PresenceKind; person: PresencePerson }>()
  const leftAt = new Map<string, number>()
  let shown: ShownGroup | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let nextId = 0

  const isMuted = () =>
    !isEnabled() || isPresenting() || participantCount() > PRESENCE_TOAST_MAX_PARTICIPANTS

  const hide = () => {
    if (shown) sink.dismiss(shown.id)
    shown = null
  }

  const render = (group: ShownGroup) => {
    const person = group.joined.at(-1) ?? group.left.at(-1)
    if (!person) return hide()
    const joined = group.joined.length ? summarize('join', group.joined) : null
    const left = group.left.length ? summarize('leave', group.left) : null
    sink.show({
      id: group.id,
      message: joined ?? left ?? '',
      description: joined && left ? left : undefined,
      person,
    })
  }

  const flush = () => {
    timer = null
    const batch = [...pending.values()]
    pending.clear()
    if (!batch.length) return
    if (isMuted()) return hide()
    const at = Date.now()
    if (
      !shown ||
      at - shown.lastAt >= PRESENCE_TOAST_DURATION_MS ||
      at - shown.openedAt >= GROUP_MAX_AGE_MS
    ) {
      hide()
      shown = { id: `meet-presence-${nextId++}`, joined: [], left: [], openedAt: at, lastAt: at }
    }
    for (const { kind, person } of batch) {
      shown.joined = shown.joined.filter((p) => p.id !== person.id)
      shown.left = shown.left.filter((p) => p.id !== person.id)
      shown[kind === 'join' ? 'joined' : 'left'].push(person)
    }
    shown.lastAt = at
    render(shown)
  }

  const queue = (kind: PresenceKind, person: PresencePerson) => {
    pending.delete(person.id)
    pending.set(person.id, { kind, person })
    timer ??= setTimeout(flush, COLLECT_MS)
  }

  const retractShownLeave = (personId: string) => {
    if (isMuted()) return hide()
    if (!shown || Date.now() - shown.lastAt >= PRESENCE_TOAST_DURATION_MS) return
    if (!shown.left.some((p) => p.id === personId)) return
    shown.left = shown.left.filter((p) => p.id !== personId)
    render(shown)
  }

  return {
    joined(person: PresencePerson) {
      const left = leftAt.get(person.id)
      leftAt.delete(person.id)
      if (pending.get(person.id)?.kind === 'leave') {
        pending.delete(person.id)
        return
      }
      if (left !== undefined && Date.now() - left < REJOIN_GRACE_MS) {
        retractShownLeave(person.id)
        return
      }
      queue('join', person)
    },
    left(person: PresencePerson) {
      const at = Date.now()
      for (const [id, time] of leftAt) {
        if (at - time >= REJOIN_GRACE_MS) leftAt.delete(id)
      }
      if (pending.get(person.id)?.kind === 'join') {
        pending.delete(person.id)
        return
      }
      leftAt.set(person.id, at)
      queue('leave', person)
    },
    sync() {
      if (!isMuted()) return
      pending.clear()
      hide()
    },
    dispose() {
      if (timer) clearTimeout(timer)
      timer = null
      pending.clear()
    },
  }
}
