export type Source = 'mic' | 'camera' | 'screen'
export type LocalInput = 'mic' | 'camera'

export interface ProcessorContext {
  readonly onError: (cause: unknown) => void
}

export type MediaProcessor = (
  raw: MediaStreamTrack,
  context: ProcessorContext,
) =>
  | { track: MediaStreamTrack; dispose?: () => void }
  | Promise<{ track: MediaStreamTrack; dispose?: () => void }>

export interface MediaGrant {
  token: string
  project: string
  room: string
  session: string
  incarnation: number
  protocol: 1
}

export interface MediaPublication {
  id: string
  source?: Source
  kind: 'audio' | 'video'
  connection?: string
}

export interface MediaPeer {
  connection: string
  subject: string
  name?: string
  local?: boolean
  role?: 'host' | 'cohost' | 'member' | 'guest'
}

export type CaptionStatus =
  'connecting' | 'ready' | 'unavailable' | 'capacity' | 'overloaded' | 'expired' | 'closed'

interface MediaCaptions {
  enabled: boolean
  items: readonly {
    id: string
    connection: string
    displayName: string
    text: string
    final: boolean
  }[]
  sources: Readonly<Record<string, CaptionStatus>>
}

export interface MediaCapture {
  capture: string
  state: 'capturing' | 'stopped'
  started_ms: number
  max_ms: number
  outputs?: { video: boolean; transcription: boolean }
  video_interrupted?: boolean
  transcription_interrupted?: boolean
  reason?: string
}

export interface MediaHealthEntry {
  readonly id: string
  readonly state: 'checking' | 'unknown' | 'healthy' | 'degraded' | 'recovering' | 'exhausted'
  readonly attempts: number
}

export interface ProcessorError {
  readonly code: 'processor_failed'
  readonly source: LocalInput
  readonly cause: unknown
}

export interface MediaSnapshot {
  state: 'idle' | 'connected' | 'joined' | 'closed'
  recovery?: string
  mediaHealth?: readonly MediaHealthEntry[]
  captions?: MediaCaptions
  transcription?: MediaCapture
  processorError?: ProcessorError
  error?: Error & { code?: string }
  participants: readonly MediaPeer[]
  publications: readonly MediaPublication[]
  remoteTracks: readonly { id: string; track: MediaStreamTrack; connection?: string }[]
  localTracks: Partial<Record<Source, MediaStreamTrack>>
  visibleCameraLimit: number
}

interface LayerDemand {
  producerId: string
  spatialLayer: number
  temporalLayer: number
}

export interface InboundStatEntry {
  producerId: string
  statsId: string
  consumerId: string
  kind: string
  active: boolean
  packetsReceived: number
  framesDecoded: number | undefined
  totalAudioEnergy: number | undefined
  bytesReceived: number
}

export interface PlatformSession {
  getSnapshot(): MediaSnapshot
  subscribe(listener: () => void): () => void
  join(url: string, grant: MediaGrant): Promise<void>
  leave(): Promise<void> | void
  toggleCaptions?(enabled: boolean): Promise<{ enabled: boolean }>
  toggleCapture?(
    enabled: boolean,
    outputs?: { video: boolean; transcription: boolean },
  ): Promise<unknown>
  setSource(source: Source, enabled: boolean, deviceId?: string): Promise<unknown>
  setProcessor?(source: LocalInput, processor: MediaProcessor | undefined): Promise<unknown>
  selectDevice(source: 'mic' | 'camera', deviceId: string): Promise<unknown>
  selectSpeaker(deviceId: string): Promise<unknown>
  speakerSupported: boolean
  setReceiverDemand(
    revision: number,
    selection: { visible: LayerDemand[]; pins: LayerDemand[] },
  ): Promise<unknown>
  inboundStats?(): Promise<readonly InboundStatEntry[]>
}

export interface PlatformSdk {
  AuthorizationError: new (code: string, message: string) => Error
  MeetingSession: new (options: {
    iceTransportPolicy?: 'relay'
    turnTransport?: 'udp' | 'tcp'
    videoCodec?: 'vp9'
    onRtpSender?: (sender: RTCRtpSender, media: { source: Source }) => void
    onRtpReceiver?: (
      receiver: RTCRtpReceiver,
      media: { producerId: string; kind: 'audio' | 'video'; connection?: string },
    ) => void
    recovery: { recapture: boolean; freshGrant(): Promise<MediaGrant> }
  }) => PlatformSession
  attachTrack(
    element: HTMLMediaElement,
    track: MediaStreamTrack,
    onError: (error: unknown) => void,
    onBlocked?: (blocked: boolean) => void,
  ): () => void
}

export async function loadPlatformSdk(): Promise<PlatformSdk> {
  return await import('@frappe/finch')
}
