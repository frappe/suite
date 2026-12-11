import { api, client } from '@/api'

export type MediaRoute = { backend: 'meet' } | AlternateMediaRoute

export interface AlternateMediaRoute {
  backend: 'alternate'
  call: string | null
  end_to_end_encrypted: false
  e2ee_pending: boolean
  transport: 'direct-or-relay' | 'relay-udp' | 'relay-tcp'
  recording: boolean
  transcription: boolean
  captions: boolean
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
    data.end_to_end_encrypted === false &&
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
    }
  }
  throw new Error('The meeting media service returned an invalid route.')
}
