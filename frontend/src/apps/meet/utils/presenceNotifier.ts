import { translate as __ } from '@/platform/translation'

/** Above this many people in the meeting, join/leave toasts are not shown. */
export const PRESENCE_TOAST_MAX_PARTICIPANTS = 15
/** Joins (or leaves) this close together share one toast. Matches the toast duration. */
export const PRESENCE_GROUP_WINDOW_MS = 3000
/** A person who rejoins within this time of leaving produces no toast. */
export const PRESENCE_REJOIN_GRACE_MS = 10_000

export type PresenceKind = 'join' | 'leave'

export interface PresencePerson {
  id: string
  name: string
  avatar?: string | null
}

export interface PresenceToast {
  id: string
  kind: PresenceKind
  message: string
  /** The most recent person in the group, for the toast's avatar. */
  person: PresencePerson
}

export interface PresenceToastSink {
  show(toast: PresenceToast): void
  dismiss(id: string): void
}

export interface PresenceNotifierOptions {
  sink: PresenceToastSink
  /** People in the meeting, including the local user, after the change. */
  participantCount: () => number
  isEnabled: () => boolean
  isPresenting: () => boolean
  now?: () => number
}

export interface PresenceNotifier {
  joined(person: PresencePerson): void
  left(person: PresencePerson): void
}

interface Group {
  id: string
  people: PresencePerson[]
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

/**
 * Turns participant joins and leaves into few, grouped toasts: bursts share one
 * toast that updates in place, quick rejoins are silent, and nothing is shown
 * in large meetings, while presenting, or when the user turned them off.
 */
export function createPresenceNotifier(options: PresenceNotifierOptions): PresenceNotifier {
  const { sink, participantCount, isEnabled, isPresenting, now = Date.now } = options
  const groups: Record<PresenceKind, Group | null> = { join: null, leave: null }
  const leftAt = new Map<string, number>()
  let nextId = 0

  const openGroup = (kind: PresenceKind, at: number): Group | null => {
    const group = groups[kind]
    return group && at - group.lastAt < PRESENCE_GROUP_WINDOW_MS ? group : null
  }

  const show = (kind: PresenceKind, group: Group) => {
    sink.show({
      id: group.id,
      kind,
      message: summarize(kind, group.people),
      person: group.people[group.people.length - 1],
    })
  }

  const isMuted = () =>
    !isEnabled() || isPresenting() || participantCount() > PRESENCE_TOAST_MAX_PARTICIPANTS

  const record = (kind: PresenceKind, person: PresencePerson, at: number) => {
    if (isMuted()) return
    let group = openGroup(kind, at)
    if (!group) {
      group = { id: `meet-presence-${kind}-${nextId++}`, people: [], lastAt: at }
      groups[kind] = group
    }
    group.people = [...group.people.filter((p) => p.id !== person.id), person]
    group.lastAt = at
    show(kind, group)
  }

  const forgetLeave = (personId: string, at: number) => {
    const group = openGroup('leave', at)
    if (!group || !group.people.some((p) => p.id === personId)) return
    group.people = group.people.filter((p) => p.id !== personId)
    if (group.people.length) show('leave', group)
    else {
      sink.dismiss(group.id)
      groups.leave = null
    }
  }

  return {
    joined(person) {
      const at = now()
      const left = leftAt.get(person.id)
      leftAt.delete(person.id)
      if (left !== undefined && at - left < PRESENCE_REJOIN_GRACE_MS) {
        forgetLeave(person.id, at)
        return
      }
      record('join', person, at)
    },
    left(person) {
      const at = now()
      for (const [id, time] of leftAt) {
        if (at - time >= PRESENCE_REJOIN_GRACE_MS) leftAt.delete(id)
      }
      leftAt.set(person.id, at)
      record('leave', person, at)
    },
  }
}
