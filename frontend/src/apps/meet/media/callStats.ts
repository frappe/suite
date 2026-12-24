export type MeetingRecoveryState = 'healthy' | 'reconnecting' | 'failed'

export type RecoveryTimelineEntry = {
  at: string
  state: MeetingRecoveryState
  detail?: string
}

export type CounterSample = {
  bytes: number
  packets: number
  lost: number
  timestamp: number
}

export type RTCStreamStats = {
  id: string
  direction: 'send' | 'receive'
  kind: 'audio' | 'video'
  source: 'microphone' | 'camera' | 'screen' | 'remote audio' | 'remote video' | 'remote screen'
  participantId?: string
  codec?: string
  bitrate?: number
  packetLoss?: number
  jitter?: number
  rtt?: number
  width?: number
  height?: number
  fps?: number
  framesDropped?: number
  framesProcessed?: number
  qualityLimitation?: string
  scalabilityMode?: string
  nackCount?: number
  pliCount?: number
  firCount?: number
  jitterBufferDelay?: number
  concealedSamples?: number
  totalSamples?: number
  paused: boolean
  muted: boolean
}

export type RTCStatsSnapshot = {
  timestamp: number
  quality: 'good' | 'poor' | 'critical' | 'unknown'
  rtt?: number
  jitter?: number
  inboundPacketLoss?: number
  outboundPacketLoss?: number
  uploadBitrate?: number
  downloadBitrate: number
  availableOutgoingBitrate?: number
  protocol?: string
  localCandidateType?: string
  remoteCandidateType?: string
  signalingConnected: boolean
  sendTransportState: string
  receiveTransportState: string
  streams: RTCStreamStats[]
}

export const RTC_STATS_POLL_INTERVAL_MS = 1000

export function calculateBitrate(
  previous: CounterSample | undefined,
  current: CounterSample,
): number | undefined {
  if (!previous || current.bytes < previous.bytes) return undefined
  const elapsedMs = current.timestamp - previous.timestamp
  if (elapsedMs <= 0) return undefined
  return ((current.bytes - previous.bytes) * 8 * 1000) / elapsedMs
}

export interface CallDiagnostics {
  connected: boolean
  transport: { route: string; state: string }
  audio?: {
    participantId?: string
    paused: boolean
    muted: boolean
    enabled: boolean | null
    trackState: string
  }[]
}
