export type Platform = 'win' | 'mac' | 'linux' | 'unknown'

export interface ParticipantPreview {
  user_id: string
  subject: string
  full_name: string
  avatar_url?: string
  is_guest?: boolean
}

export interface Participant {
  user_id: string
  tile_key?: string
  user_name: string
  avatar: string | null
  initials: string
  audio_enabled?: boolean
  video_enabled?: boolean
  is_guest?: boolean
  isLocalScreenShare?: boolean
}

export interface ChatQuote {
  messageId: string
  message: string
  fromName: string
}

export interface SharedStageState {
  epoch: string
  protocolVersion: 1
  version: number
  participantIds: string[]
  activeSpeakerIds: string[]
  presentationOrders?: Record<string, string[]>
  excludedParticipantId?: string
}

export function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface PollOption {
  id: string
  text: string
  votes: number
}

export interface PollPayloadFE {
  pollId: string
  createdBy: string
  createdByName?: string
  question: string
  options: PollOption[]
  isActive: boolean
  hasVoted?: boolean
  createdAt?: string
}
