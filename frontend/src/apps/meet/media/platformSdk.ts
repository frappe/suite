export type Source = 'mic' | 'camera' | 'screen'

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

export interface MediaSnapshot {
  state: 'idle' | 'connected' | 'joined' | 'closed'
  recovery?: string
  captions?: MediaCaptions
  transcription?: MediaCapture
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
  selectDevice(source: 'mic' | 'camera', deviceId: string): Promise<unknown>
  selectSpeaker(deviceId: string): Promise<unknown>
  speakerSupported: boolean
  setReceiverDemand(
    revision: number,
    selection: { visible: LayerDemand[]; pins: LayerDemand[] },
  ): Promise<unknown>
}

export interface PlatformSdk {
  AuthorizationError: new (code: string, message: string) => Error
  MeetingSession: new (options: {
    iceTransportPolicy?: 'relay'
    turnTransport?: 'udp' | 'tcp'
    recovery: { recapture: boolean; freshGrant(): Promise<MediaGrant> }
  }) => PlatformSession
  attachTrack(
    element: HTMLMediaElement,
    track: MediaStreamTrack,
    onError: (error: unknown) => void,
    onBlocked?: (blocked: boolean) => void,
  ): () => void
}

export async function loadPlatformSdk(path: string): Promise<PlatformSdk> {
  const url = new URL(path, window.location.origin)
  if (url.origin !== window.location.origin || !/^\/(files|assets)\//.test(url.pathname)) {
    throw new Error('The configured media SDK URL is invalid.')
  }
  const sdk: PlatformSdk = await import(/* @vite-ignore */ url.href)
  if (
    typeof sdk.MeetingSession !== 'function' ||
    typeof sdk.AuthorizationError !== 'function' ||
    typeof sdk.attachTrack !== 'function'
  ) {
    throw new Error('The configured media SDK is unavailable.')
  }
  return sdk
}
