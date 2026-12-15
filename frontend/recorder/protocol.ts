import type {
  ContentShareKind,
  RecordedContentShare,
  RecorderProjectionVersion,
  RecorderStageParticipant,
  RecorderStageProducer,
  RecorderStageProjectionEvent,
  RecorderStageProjectionPayload,
  RecorderStageSnapshot,
  RecordingProjectionSnapshotResponse,
  RecordingProofChallenge,
  RecordingProofResponse,
} from '../../suite/meet/types'
import { parseSharedStage } from '../src/apps/meet/utils/sharedStage'

interface RecorderParticipantUserData {
  name?: string
  avatar?: string | null
  audio_enabled?: boolean
  video_enabled?: boolean
  is_guest?: boolean
}

export interface RecorderParticipantData {
  participantId?: string
  user_id?: string
  user_name?: string
  avatar?: string | null
  audio_enabled?: boolean
  video_enabled?: boolean
  is_guest?: boolean
  userData?: RecorderParticipantUserData
}

export interface RecorderParticipantUpdate {
  participantId?: string
  user_id?: string
  user_name?: string
  avatar?: string | null
  initials?: string
  audio_enabled?: boolean
  video_enabled?: boolean
  is_guest?: boolean
  userData?: RecorderParticipantUserData
}

export interface ProducerEvent {
  producerId: string
  participantId: string
  isScreen: boolean
}

type RecordingChallengeMessage = RecordingProofChallenge

const exactKeys = (
  value: unknown,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean => {
  if (!value || typeof value !== 'object') return false
  const keys = Object.keys(value)
  return (
    required.every((key) => keys.includes(key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key))
  )
}

const optionalString = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string'
const optionalBoolean = (value: unknown): value is boolean | undefined =>
  value === undefined || typeof value === 'boolean'
const optionalAvatar = (value: unknown): value is string | null | undefined =>
  value === undefined || value === null || typeof value === 'string'

type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject
type JsonObject = Record<string, JsonValue>
const jsonValue = (value: unknown): value is JsonValue => {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  )
    return true
  if (Array.isArray(value)) return value.every(jsonValue)
  return record(value)
}
const record = (value: unknown): value is JsonObject =>
  typeof value === 'object' &&
  value !== null &&
  !Array.isArray(value) &&
  Object.values(value).every(jsonValue)
const nonemptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0
const canonicalTimestamp = (value: unknown): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value))
    return false
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value
}
const stringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(nonemptyString)

const parseStageParticipant = (value: unknown): RecorderStageParticipant | null => {
  if (
    !record(value) ||
    !exactKeys(value, ['participant_id', 'name', 'audio_enabled', 'video_enabled'], ['avatar']) ||
    !nonemptyString(value.participant_id) ||
    !nonemptyString(value.name) ||
    (typeof value.avatar !== 'undefined' && !nonemptyString(value.avatar)) ||
    typeof value.audio_enabled !== 'boolean' ||
    typeof value.video_enabled !== 'boolean'
  )
    return null
  const identity: Pick<RecorderStageParticipant, 'participant_id' | 'name' | 'avatar'> = {
    participant_id: value.participant_id,
    name: value.name,
  }
  if (typeof value.avatar === 'string') identity.avatar = value.avatar
  return {
    ...identity,
    audio_enabled: value.audio_enabled,
    video_enabled: value.video_enabled,
  }
}

const parseStageProducer = (value: unknown): RecorderStageProducer | null => {
  if (
    !record(value) ||
    !exactKeys(value, [
      'producer_id',
      'participant_id',
      'kind',
      'paused',
      'is_screen',
      'observed_at',
    ]) ||
    !nonemptyString(value.producer_id) ||
    !nonemptyString(value.participant_id) ||
    (value.kind !== 'audio' && value.kind !== 'video') ||
    typeof value.paused !== 'boolean' ||
    typeof value.is_screen !== 'boolean' ||
    (value.is_screen === true && value.kind !== 'video') ||
    !canonicalTimestamp(value.observed_at)
  )
    return null
  return {
    producer_id: value.producer_id,
    participant_id: value.participant_id,
    kind: value.kind,
    paused: value.paused,
    is_screen: value.is_screen,
    observed_at: value.observed_at,
  }
}

const CONTENT_SHARE_KINDS: ReadonlySet<string> = new Set<ContentShareKind>([
  'document',
  'spreadsheet',
  'presentation',
  'whiteboard',
])
const MAX_SHARE_TITLE = 200
const MAX_SHARER_NAME = 140

const boundedText = (value: unknown, max: number): value is string =>
  nonemptyString(value) && value.trim().length > 0 && [...value].length <= max

const isContentShareKind = (value: unknown): value is ContentShareKind =>
  typeof value === 'string' && CONTENT_SHARE_KINDS.has(value)

export const parseRecordedContentShare = (value: unknown): RecordedContentShare | null => {
  if (!record(value) || !exactKeys(value, ['title', 'sharer_name', 'kind'])) return null
  const { title, sharer_name: sharerName, kind } = value
  if (
    !boundedText(title, MAX_SHARE_TITLE) ||
    !boundedText(sharerName, MAX_SHARER_NAME) ||
    !isContentShareKind(kind)
  )
    return null
  return { title, sharer_name: sharerName, kind }
}

const projectionVersion = (value: unknown): RecorderProjectionVersion | null =>
  value === 1 || value === 2 ? value : null

const parseProjectionPayload = (
  value: unknown,
  version: RecorderProjectionVersion = 1,
): RecorderStageProjectionPayload | null => {
  if (!record(value) || !nonemptyString(value.type)) return null
  switch (value.type) {
    case 'content_share': {
      if (version < 2 || !exactKeys(value, ['type', 'share'])) return null
      if (value.share === null) return { type: 'content_share', share: null }
      const share = parseRecordedContentShare(value.share)
      return share ? { type: 'content_share', share } : null
    }
    case 'participant_joined':
    case 'participant_updated': {
      if (!exactKeys(value, ['type', 'participant'])) return null
      const participant = parseStageParticipant(value.participant)
      return participant ? { type: value.type, participant } : null
    }
    case 'participant_left':
      return exactKeys(value, ['type', 'participant_id']) && nonemptyString(value.participant_id)
        ? { type: value.type, participant_id: value.participant_id }
        : null
    case 'producer_created': {
      if (!exactKeys(value, ['type', 'producer'])) return null
      const producer = parseStageProducer(value.producer)
      return producer ? { type: value.type, producer } : null
    }
    case 'producer_updated':
      return exactKeys(value, ['type', 'producer_id', 'paused']) &&
        nonemptyString(value.producer_id) &&
        typeof value.paused === 'boolean'
        ? {
            type: value.type,
            producer_id: value.producer_id,
            paused: value.paused,
          }
        : null
    case 'producer_closed':
      return exactKeys(value, ['type', 'producer_id', 'participant_id', 'is_screen']) &&
        nonemptyString(value.producer_id) &&
        nonemptyString(value.participant_id) &&
        typeof value.is_screen === 'boolean'
        ? {
            type: value.type,
            producer_id: value.producer_id,
            participant_id: value.participant_id,
            is_screen: value.is_screen,
          }
        : null
    case 'media_control':
      return exactKeys(value, ['type', 'participant_id', 'action']) &&
        nonemptyString(value.participant_id) &&
        (value.action === 'mute' ||
          value.action === 'unmute' ||
          value.action === 'video_off' ||
          value.action === 'video_on')
        ? {
            type: value.type,
            participant_id: value.participant_id,
            action: value.action,
          }
        : null
    case 'shared_stage': {
      const state = parseSharedStage(value.state)
      return exactKeys(value, ['type', 'state']) && state ? { type: 'shared_stage', state } : null
    }
    case 'active_speaker':
      return exactKeys(value, ['type', 'participant_ids']) && stringArray(value.participant_ids)
        ? { type: value.type, participant_ids: value.participant_ids }
        : null
    case 'hand_raised':
      return exactKeys(value, ['type', 'participant_id', 'raised']) &&
        nonemptyString(value.participant_id) &&
        typeof value.raised === 'boolean'
        ? {
            type: value.type,
            participant_id: value.participant_id,
            raised: value.raised,
          }
        : null
    case 'reaction':
      return exactKeys(value, ['type', 'from_user', 'reaction']) &&
        nonemptyString(value.from_user) &&
        nonemptyString(value.reaction)
        ? {
            type: value.type,
            from_user: value.from_user,
            reaction: value.reaction,
          }
        : null
    case 'chat_message':
      return exactKeys(value, ['type', 'message_id', 'message', 'from_user', 'from_name']) &&
        nonemptyString(value.message_id) &&
        nonemptyString(value.message) &&
        nonemptyString(value.from_user) &&
        nonemptyString(value.from_name)
        ? {
            type: value.type,
            message_id: value.message_id,
            message: value.message,
            from_user: value.from_user,
            from_name: value.from_name,
          }
        : null
    default:
      return null
  }
}

export const parseRecorderStageSnapshot = (value: unknown): RecorderStageSnapshot | null => {
  if (
    !record(value) ||
    !exactKeys(
      value,
      [
        'protocol_version',
        'room_id',
        'cursor',
        'observed_at',
        'participants',
        'producers',
        'raised_hands',
        'active_speaker_ids',
      ],
      ['shared_stage', 'content_share'],
    ) ||
    projectionVersion(value.protocol_version) === null ||
    (value.content_share !== undefined &&
      (value.protocol_version !== 2 || !parseRecordedContentShare(value.content_share))) ||
    !nonemptyString(value.room_id) ||
    typeof value.cursor !== 'number' ||
    !Number.isSafeInteger(value.cursor) ||
    value.cursor < 0 ||
    !canonicalTimestamp(value.observed_at) ||
    !Array.isArray(value.participants) ||
    !Array.isArray(value.producers) ||
    !record(value.raised_hands) ||
    !stringArray(value.active_speaker_ids) ||
    (value.shared_stage !== undefined && !parseSharedStage(value.shared_stage))
  )
    return null
  const participants: RecorderStageParticipant[] = []
  for (const participantValue of value.participants) {
    const participant = parseStageParticipant(participantValue)
    if (!participant) return null
    participants.push(participant)
  }
  const producers: RecorderStageProducer[] = []
  for (const producerValue of value.producers) {
    const producer = parseStageProducer(producerValue)
    if (!producer) return null
    producers.push(producer)
  }
  const observedAt = value.observed_at
  const participantIds = new Set(
    participants.flatMap((participant) => (participant ? [participant.participant_id] : [])),
  )
  const producerIds = new Set(
    producers.flatMap((producer) => (producer ? [producer.producer_id] : [])),
  )
  if (
    participantIds.size !== participants.length ||
    producerIds.size !== producers.length ||
    producers.some(
      (producer) =>
        !participantIds.has(producer.participant_id) || producer.observed_at > observedAt,
    ) ||
    Object.entries(value.raised_hands).some(
      ([participantId, timestamp]) =>
        !participantIds.has(participantId) || !canonicalTimestamp(timestamp),
    ) ||
    new Set(value.active_speaker_ids).size !== value.active_speaker_ids.length ||
    value.active_speaker_ids.some((id) => !participantIds.has(id))
  )
    return null
  const snapshot: RecorderStageSnapshot = {
    protocol_version: value.protocol_version === 2 ? 2 : 1,
    room_id: value.room_id,
    cursor: Number(value.cursor),
    observed_at: observedAt,
    participants,
    producers,
    raised_hands: Object.fromEntries(
      Object.entries(value.raised_hands).map(([participantId, timestamp]) => [
        participantId,
        String(timestamp),
      ]),
    ),
    active_speaker_ids: value.active_speaker_ids,
  }
  if (value.shared_stage !== undefined)
    snapshot.shared_stage = parseSharedStage(value.shared_stage)!
  const contentShare =
    value.content_share === undefined ? null : parseRecordedContentShare(value.content_share)
  if (contentShare) snapshot.content_share = contentShare
  return snapshot
}

export const parseRecordingProjectionSnapshotResponse = (
  value: unknown,
): RecordingProjectionSnapshotResponse | null => {
  if (!record(value) || typeof value.success !== 'boolean') return null
  if (value.success) {
    if (!exactKeys(value, ['success', 'snapshot'])) return null
    const snapshot = parseRecorderStageSnapshot(value.snapshot)
    return snapshot ? { success: true, snapshot } : null
  }
  return exactKeys(value, ['success', 'error']) && nonemptyString(value.error)
    ? { success: false, error: value.error }
    : null
}

export const parseRecorderStageProjectionEvent = (
  value: unknown,
): RecorderStageProjectionEvent | null => {
  if (
    !record(value) ||
    !exactKeys(value, ['protocol_version', 'room_id', 'cursor', 'observed_at', 'payload']) ||
    projectionVersion(value.protocol_version) === null ||
    !nonemptyString(value.room_id) ||
    typeof value.cursor !== 'number' ||
    !Number.isSafeInteger(value.cursor) ||
    value.cursor <= 0 ||
    !canonicalTimestamp(value.observed_at)
  )
    return null
  const version = projectionVersion(value.protocol_version) ?? 1
  const payload = parseProjectionPayload(value.payload, version)
  return payload
    ? {
        protocol_version: version,
        room_id: value.room_id,
        cursor: value.cursor,
        observed_at: value.observed_at,
        payload,
      }
    : null
}

const parseParticipantUserData = (value: unknown): RecorderParticipantUserData | null => {
  if (typeof value !== 'object' || value === null) return null
  const name = 'name' in value ? value.name : undefined
  const avatar = 'avatar' in value ? value.avatar : undefined
  const audioEnabled = 'audio_enabled' in value ? value.audio_enabled : undefined
  const videoEnabled = 'video_enabled' in value ? value.video_enabled : undefined
  const isGuest = 'is_guest' in value ? value.is_guest : undefined
  if (
    !optionalString(name) ||
    !optionalAvatar(avatar) ||
    !optionalBoolean(audioEnabled) ||
    !optionalBoolean(videoEnabled) ||
    !optionalBoolean(isGuest)
  )
    return null
  return {
    name,
    avatar,
    audio_enabled: audioEnabled,
    video_enabled: videoEnabled,
    is_guest: isGuest,
  }
}

export const parseConsumerId = (value: unknown): string | null => {
  if (typeof value !== 'object' || value === null) return null
  const consumerId = 'consumerId' in value ? value.consumerId : undefined
  return typeof consumerId === 'string' && consumerId ? consumerId : null
}

export const parseParticipantUpdate = (value: unknown): RecorderParticipantUpdate | null => {
  if (typeof value !== 'object' || value === null) return null
  const participantId = 'participantId' in value ? value.participantId : undefined
  const userId = 'user_id' in value ? value.user_id : undefined
  const userName = 'user_name' in value ? value.user_name : undefined
  const avatar = 'avatar' in value ? value.avatar : undefined
  const initials = 'initials' in value ? value.initials : undefined
  const audioEnabled = 'audio_enabled' in value ? value.audio_enabled : undefined
  const videoEnabled = 'video_enabled' in value ? value.video_enabled : undefined
  const isGuest = 'is_guest' in value ? value.is_guest : undefined
  const userDataValue = 'userData' in value ? value.userData : undefined
  const userData = userDataValue === undefined ? undefined : parseParticipantUserData(userDataValue)
  if (
    !optionalString(participantId) ||
    !optionalString(userId) ||
    !optionalString(userName) ||
    !optionalAvatar(avatar) ||
    !optionalString(initials) ||
    !optionalBoolean(audioEnabled) ||
    !optionalBoolean(videoEnabled) ||
    !optionalBoolean(isGuest) ||
    (userDataValue !== undefined && !userData)
  )
    return null
  const update: RecorderParticipantUpdate = {}
  if ('participantId' in value) update.participantId = participantId
  if ('user_id' in value) update.user_id = userId
  if ('user_name' in value) update.user_name = userName
  if ('avatar' in value) update.avatar = avatar
  if ('initials' in value) update.initials = initials
  if ('audio_enabled' in value) update.audio_enabled = audioEnabled
  if ('video_enabled' in value) update.video_enabled = videoEnabled
  if ('is_guest' in value) update.is_guest = isGuest
  if ('userData' in value) update.userData = userData || undefined
  return update
}

export const parseRecordingChallenge = (value: unknown): RecordingChallengeMessage | null => {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    !exactKeys(value, ['protocol_version', 'jti', 'socket_id', 'nonce', 'issued_at', 'expires_at'])
  )
    return null
  const protocolVersion = 'protocol_version' in value ? value.protocol_version : undefined
  const jti = 'jti' in value ? value.jti : undefined
  const socketId = 'socket_id' in value ? value.socket_id : undefined
  const nonce = 'nonce' in value ? value.nonce : undefined
  const issuedAt = 'issued_at' in value ? value.issued_at : undefined
  const expiresAt = 'expires_at' in value ? value.expires_at : undefined
  if (
    protocolVersion !== 1 ||
    typeof jti !== 'string' ||
    !jti ||
    typeof socketId !== 'string' ||
    !socketId ||
    typeof nonce !== 'string' ||
    !/^[A-Za-z0-9_-]{43}$/.test(nonce) ||
    typeof issuedAt !== 'number' ||
    !Number.isSafeInteger(issuedAt) ||
    typeof expiresAt !== 'number' ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt - issuedAt !== 10
  )
    return null
  return {
    protocol_version: protocolVersion,
    jti,
    socket_id: socketId,
    nonce,
    issued_at: issuedAt,
    expires_at: expiresAt,
  }
}

export const parseRecordingProofResponse = (value: unknown): RecordingProofResponse | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  if (!('protocol_version' in value) || value.protocol_version !== 1 || !('success' in value))
    return null
  if (value.success === true && exactKeys(value, ['protocol_version', 'success'])) {
    return { protocol_version: 1, success: true }
  }
  if (
    value.success === false &&
    exactKeys(value, ['protocol_version', 'success', 'reason_code'], ['diagnostic']) &&
    'reason_code' in value &&
    value.reason_code === 'invalid_proof' &&
    (!('diagnostic' in value) ||
      (typeof value.diagnostic === 'string' && value.diagnostic.length <= 256))
  ) {
    const response: Extract<RecordingProofResponse, { success: false }> = {
      protocol_version: 1,
      success: false,
      reason_code: 'invalid_proof',
    }
    if ('diagnostic' in value && typeof value.diagnostic === 'string')
      response.diagnostic = value.diagnostic
    return response
  }
  return null
}

export const parseRequestResponse = (
  value: unknown,
): { success: boolean; error?: string } | null => {
  if (typeof value !== 'object' || value === null) return null
  const success = 'success' in value ? value.success : undefined
  const error = 'error' in value ? value.error : undefined
  if (typeof success !== 'boolean' || !optionalString(error)) return null
  return { success, error }
}

export const parseScreenShareStarted = (
  value: unknown,
): {
  participantId: string
  consumerId: string
  producerId: string
  stream: MediaStream
} | null => {
  if (typeof value !== 'object' || value === null) return null
  const participantId = 'participantId' in value ? value.participantId : undefined
  const stream = 'stream' in value ? value.stream : undefined
  const consumer = 'consumer' in value ? value.consumer : undefined
  if (
    typeof participantId !== 'string' ||
    !participantId ||
    typeof MediaStream === 'undefined' ||
    !(stream instanceof MediaStream) ||
    typeof consumer !== 'object' ||
    consumer === null ||
    !('id' in consumer) ||
    typeof consumer.id !== 'string' ||
    !consumer.id ||
    !('producerId' in consumer) ||
    typeof consumer.producerId !== 'string' ||
    !consumer.producerId
  )
    return null
  return {
    participantId,
    consumerId: consumer.id,
    producerId: consumer.producerId,
    stream,
  }
}
