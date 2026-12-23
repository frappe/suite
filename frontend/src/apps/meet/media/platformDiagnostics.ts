import { computed, ref, watch, type Ref } from 'vue'

import { useE2EEState } from '../composables/useE2EEState'
import {
  calculateBitrate,
  RTC_STATS_POLL_INTERVAL_MS,
  type CallDiagnostics,
  type CounterSample,
  type MeetingRecoveryState,
  type RecoveryTimelineEntry,
  type RTCStatsSnapshot,
  type RTCStreamStats,
} from './callStats'
import type {
  InboundStatEntry,
  MediaPublication,
  MediaSnapshot,
  PlatformSession,
} from './platformSdk'
import type { CallRoute } from './route'

type TransportMode = CallRoute['transport']

const RECOVERY_TIMELINE_LIMIT = 40
const LOCAL_SOURCES = [
  { key: 'mic', kind: 'audio', source: 'microphone' },
  { key: 'camera', kind: 'video', source: 'camera' },
  { key: 'screen', kind: 'video', source: 'screen' },
] as const

const EMPTY_SNAPSHOT: RTCStatsSnapshot = {
  timestamp: 0,
  quality: 'unknown',
  downloadBitrate: 0,
  signalingConnected: false,
  sendTransportState: 'closed',
  receiveTransportState: 'closed',
  streams: [],
}

const isStopped = (snapshot: MediaSnapshot | undefined) =>
  !snapshot || snapshot.state === 'idle' || snapshot.state === 'closed'

const finite = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const remoteSource = (pub: MediaPublication | undefined, kind: 'audio' | 'video') =>
  pub?.source === 'screen' ? 'remote screen' : kind === 'audio' ? 'remote audio' : 'remote video'

export function derivePlatformQuality(
  snapshot: MediaSnapshot | undefined,
): RTCStatsSnapshot['quality'] {
  if (isStopped(snapshot)) return 'unknown'
  const health = snapshot!.mediaHealth ?? []
  if (snapshot!.recovery || health.some((entry) => entry.state === 'exhausted')) return 'critical'
  if (health.some((entry) => entry.state === 'degraded' || entry.state === 'recovering'))
    return 'poor'
  return snapshot!.state === 'joined' ? 'good' : 'unknown'
}

export function derivePlatformLifecycle(snapshot: MediaSnapshot | undefined): string {
  if (isStopped(snapshot)) return 'stopped'
  if (snapshot!.recovery) return 'recovering'
  const health = snapshot!.mediaHealth ?? []
  if (health.some((entry) => entry.state === 'exhausted')) return 'failed'
  if (health.some((entry) => entry.state === 'recovering')) return 'recovering'
  if (health.some((entry) => entry.state === 'degraded')) return 'degraded'
  return snapshot!.state === 'joined' ? 'ready' : 'starting'
}

function transportStateFor(
  snapshot: MediaSnapshot | undefined,
): 'closed' | 'connecting' | 'connected' {
  if (isStopped(snapshot)) return 'closed'
  if (snapshot!.recovery) return 'connecting'
  return snapshot!.state === 'joined' ? 'connected' : 'connecting'
}

const routeFields = (transport: TransportMode) =>
  transport.startsWith('relay-')
    ? { protocol: transport.slice(6), localCandidateType: 'relay' }
    : {}

function streamSettings(track: MediaStreamTrack | undefined) {
  const settings = track?.getSettings?.()
  return {
    width: finite(settings?.width),
    height: finite(settings?.height),
    fps: finite(settings?.frameRate),
  }
}

export function buildPlatformStatsSnapshot(
  snapshot: MediaSnapshot | undefined,
  transport: TransportMode,
  inboundStats: readonly InboundStatEntry[] | undefined,
  previousSamples: Map<string, CounterSample>,
  now = Date.now(),
): RTCStatsSnapshot {
  if (!snapshot) return { ...EMPTY_SNAPSHOT, timestamp: now }
  const publications = new Map(snapshot.publications.map((pub) => [pub.id, pub]))
  const remoteTracks = new Map(snapshot.remoteTracks.map((entry) => [entry.id, entry]))
  const streams: RTCStreamStats[] = []

  for (const { key, kind, source } of LOCAL_SOURCES) {
    const track = snapshot.localTracks[key]
    if (!track) continue
    streams.push({
      id: `local-${key}`,
      direction: 'send',
      kind,
      source,
      ...streamSettings(track),
      paused: !track.enabled,
      muted: track.muted,
    })
  }

  let downloadBitrate = 0
  if (inboundStats) {
    const seen = new Set<string>()
    for (const entry of inboundStats) {
      const pub = publications.get(entry.producerId)
      const remote = remoteTracks.get(entry.producerId)
      const kind = entry.kind === 'audio' ? 'audio' : 'video'
      const key = entry.statsId || entry.consumerId
      seen.add(key)
      const sample: CounterSample = {
        bytes: entry.bytesReceived,
        packets: entry.packetsReceived,
        lost: 0,
        timestamp: now,
      }
      const bitrate = calculateBitrate(previousSamples.get(key), sample)
      previousSamples.set(key, sample)
      if (bitrate !== undefined) downloadBitrate += bitrate
      streams.push({
        id: entry.consumerId || entry.producerId,
        direction: 'receive',
        kind,
        source: remoteSource(pub, kind),
        participantId: pub?.connection ?? remote?.connection,
        bitrate,
        framesProcessed: entry.framesDecoded,
        ...streamSettings(remote?.track),
        paused: !entry.active,
        muted: remote?.track.muted ?? false,
      })
    }
    for (const key of previousSamples.keys()) if (!seen.has(key)) previousSamples.delete(key)
  } else {
    for (const remote of snapshot.remoteTracks) {
      const pub = publications.get(remote.id)
      const kind = remote.track.kind === 'audio' ? 'audio' : 'video'
      streams.push({
        id: remote.id,
        direction: 'receive',
        kind,
        source: remoteSource(pub, kind),
        participantId: pub?.connection ?? remote.connection,
        ...streamSettings(remote.track),
        paused: !remote.track.enabled,
        muted: remote.track.muted,
      })
    }
  }

  const transportState = transportStateFor(snapshot)
  return {
    timestamp: now,
    quality: derivePlatformQuality(snapshot),
    downloadBitrate,
    ...routeFields(transport),
    signalingConnected: snapshot.state === 'joined' || snapshot.state === 'connected',
    sendTransportState: transportState,
    receiveTransportState: transportState,
    streams,
  }
}

export function buildCallDiagnostics(
  snapshot: MediaSnapshot | undefined,
  transport: TransportMode,
  inboundStats: readonly InboundStatEntry[] | undefined,
): CallDiagnostics {
  const publications = new Map((snapshot?.publications ?? []).map((pub) => [pub.id, pub]))
  const remoteTracks = new Map((snapshot?.remoteTracks ?? []).map((entry) => [entry.id, entry]))
  return {
    connected: snapshot?.state === 'joined' || snapshot?.state === 'connected',
    transport: { route: transport, state: transportStateFor(snapshot) },
    audio: inboundStats
      ?.filter((entry) => entry.kind === 'audio')
      .map((entry) => {
        const remote = remoteTracks.get(entry.producerId)
        return {
          participantId: publications.get(entry.producerId)?.connection ?? remote?.connection,
          paused: !entry.active,
          muted: remote?.track.muted ?? false,
          enabled: remote ? remote.track.enabled : null,
          trackState: remote?.track.readyState ?? 'unknown',
        }
      }),
  }
}

export function usePlatformDiagnostics(options: {
  client: Ref<Pick<PlatformSession, 'inboundStats'> | undefined>
  snapshot: Ref<MediaSnapshot | undefined>
  route: Ref<CallRoute>
  active: Ref<boolean>
}) {
  const statsSnapshot = ref<RTCStatsSnapshot>(EMPTY_SNAPSHOT)
  const error = ref<string | null>(null)
  const recoveryTimeline = ref<RecoveryTimelineEntry[]>([])
  const samples = new Map<string, CounterSample>()
  let lastRecovery: string | undefined
  let lastExhausted = false

  const lifecycleState = computed(() => derivePlatformLifecycle(options.snapshot.value))
  const readInbound = () => options.client.value?.inboundStats?.()

  function recordRecovery(state: MeetingRecoveryState, detail?: string) {
    const entry: RecoveryTimelineEntry = { at: new Date().toISOString(), state }
    if (detail) entry.detail = detail
    recoveryTimeline.value = [...recoveryTimeline.value, entry].slice(-RECOVERY_TIMELINE_LIMIT)
  }

  watch(
    options.snapshot,
    (current) => {
      const recovery = current?.recovery
      if (recovery && recovery !== lastRecovery) recordRecovery('reconnecting', recovery)
      else if (!recovery && lastRecovery) recordRecovery('healthy')
      lastRecovery = recovery

      const exhausted = Boolean(current?.mediaHealth?.some((entry) => entry.state === 'exhausted'))
      if (exhausted && !lastExhausted) recordRecovery('failed', 'media_exhausted')
      else if (!exhausted && lastExhausted && !recovery) recordRecovery('healthy')
      lastExhausted = exhausted
    },
    { immediate: true },
  )

  watch(
    options.active,
    (on, _, onCleanup) => {
      samples.clear()
      if (!on) return
      let cancelled = false
      let timer: ReturnType<typeof setTimeout> | null = null
      const tick = async () => {
        try {
          const inbound = await readInbound()
          if (cancelled) return
          statsSnapshot.value = buildPlatformStatsSnapshot(
            options.snapshot.value,
            options.route.value.transport,
            inbound,
            samples,
          )
          error.value = null
        } catch (pollError) {
          if (!cancelled) {
            error.value =
              pollError instanceof Error ? pollError.message : 'Could not read WebRTC statistics'
          }
        }
        if (!cancelled) timer = setTimeout(() => void tick(), RTC_STATS_POLL_INTERVAL_MS)
      }
      void tick()
      onCleanup(() => {
        cancelled = true
        if (timer) clearTimeout(timer)
        samples.clear()
      })
    },
    { immediate: true },
  )

  async function buildProblemReport(meetingId: string) {
    const inbound = await readInbound()?.catch(() => undefined)
    const tracks = options.snapshot.value?.localTracks
    const localTracks = [tracks?.mic, tracks?.camera].filter((track): track is MediaStreamTrack =>
      Boolean(track),
    )
    return {
      meetingId,
      networkQuality: derivePlatformQuality(options.snapshot.value),
      localStream: localTracks.length ? new MediaStream(localTracks) : null,
      diagnostics: buildCallDiagnostics(
        options.snapshot.value,
        options.route.value.transport,
        inbound,
      ),
      recoveryTimeline: recoveryTimeline.value,
    }
  }

  return {
    statsSource: {
      snapshot: statsSnapshot,
      error,
      lifecycleState,
      recoveryTimeline,
      encryptionActive: useE2EEState().isContextReady,
    },
    buildProblemReport,
  }
}
