import type { Call, CallSnapshot, Source } from './sdk'

type Person = CallSnapshot['participants'][number]
type Changes<T> = { [K in keyof T]?: T[K] extends object | undefined ? Partial<T[K]> : T[K] }

const off = { enabled: false, pending: false }

export function person(id: string, changes: Changes<Person> = {}): Person {
  const { mic, camera, screen, ...rest } = changes
  return {
    id,
    userId: id,
    name: rest.userId ?? id,
    role: 'member',
    isLocal: false,
    isSpeaking: false,
    handRaised: false,
    mic: { muted: true, ...mic },
    camera: { enabled: false, ...camera },
    screen: { enabled: false, ...screen },
    ...rest,
  }
}

export function callSnapshot(changes: Partial<CallSnapshot> = {}): CallSnapshot {
  const can = {
    mic: true,
    camera: true,
    screen: true,
    captions: true,
    recordVideo: true,
    transcribe: true,
    lowerHands: true,
    moderate: true,
    setRoles: true,
    readData: true,
    writeData: true,
    manageData: true,
  }
  const participants = changes.participants ?? []
  return {
    status: 'joined',
    can,
    participants,
    participantCount: participants.length,
    activeSpeakerIds: [],
    pinnedIds: [],
    mic: { ...off, muted: true },
    camera: off,
    screen: off,
    speaker: { canSelect: false, blocked: false },
    devices: { mics: [], cameras: [], speakers: [] },
    chat: { messages: [], unreadCount: 0 },
    hands: [],
    reactions: [],
    polls: [],
    lobby: [],
    captions: { enabled: false, lines: [] },
    data: {},
    connection: { quality: 'good', isRestoringMedia: false },
    ...changes,
  }
}

export function publicationsOf(snapshot: CallSnapshot) {
  const on = (one: Person, source: Source) =>
    source === 'mic' ? !one.mic.muted : one[source].enabled
  return snapshot.participants.flatMap((one): ReturnType<Call['advanced']['publications']> =>
    (['mic', 'camera', 'screen'] as const).flatMap((source) =>
      !one.isLocal && on(one, source)
        ? [{ id: `${one.id}-${source}`, participantId: one.id, source, paused: false }]
        : [],
    ),
  )
}
