import { api, client } from '@/api'

import type { ParticipantPreview } from '../types'

export type MediaRoute = { backend: 'meet' } | AlternateMediaRoute
export type PreviewParticipant = Omit<ParticipantPreview, 'has_video' | 'has_audio'> & {
  subject: string
}

export interface AlternateMediaRoute {
  backend: 'alternate'
  call: string | null
  end_to_end_encrypted: boolean
  e2ee_pending: boolean
  transport: 'direct-or-relay' | 'relay-udp' | 'relay-tcp'
  recording: boolean
  transcription: boolean
  captions: boolean
  participants?: PreviewParticipant[]
}

function parseParticipants(raw: unknown): PreviewParticipant[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    if (
      !item ||
      typeof item !== 'object' ||
      !('user_id' in item) ||
      !('subject' in item) ||
      !('full_name' in item) ||
      typeof item.user_id !== 'string' ||
      typeof item.subject !== 'string' ||
      typeof item.full_name !== 'string'
    )
      return []
    const avatar_url =
      'avatar_url' in item && typeof item.avatar_url === 'string' ? item.avatar_url : undefined
    return [
      {
        user_id: item.user_id,
        subject: item.subject,
        full_name: item.full_name,
        avatar_url,
        is_guest: 'is_guest' in item && item.is_guest === true,
      },
    ]
  })
}

export async function loadMeetingMediaRoute(
  meetingId: string,
  signal: AbortSignal,
): Promise<MediaRoute> {
  const data = await client.mutation(
    api.meet.media.route,
    { meeting_id: meetingId },
    { signal, silent: true },
  )
  if (data?.backend === 'meet') return { backend: 'meet' }
  if (
    data?.backend === 'alternate' &&
    typeof data.end_to_end_encrypted === 'boolean' &&
    typeof data.e2ee_pending === 'boolean' &&
    (data.transport === 'direct-or-relay' ||
      data.transport === 'relay-udp' ||
      data.transport === 'relay-tcp') &&
    (data.call === null || typeof data.call === 'string')
  ) {
    return {
      backend: data.backend,
      call: data.call,
      end_to_end_encrypted: data.end_to_end_encrypted,
      e2ee_pending: data.e2ee_pending,
      transport: data.transport,
      recording: data.recording === true,
      transcription: data.transcription === true,
      captions: data.captions === true,
      participants: parseParticipants(data.participants),
    }
  }
  throw new Error('The meeting media service returned an invalid route.')
}
