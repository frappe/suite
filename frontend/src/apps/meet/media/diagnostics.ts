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
import type { CallRoute } from './route'
import type { Call, CallSnapshot, InboundStats, MediaHealth, Source } from './sdk'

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

const isStopped = (snapshot: CallSnapshot | undefined) =>
  !snapshot || snapshot.status === 'idle' || snapshot.status === 'ended'

const recoveryOf = (snapshot: CallSnapshot | undefined) =>
  snapshot?.status === 'reconnecting'
    ? snapshot.status
    : snapshot?.connection.isRestoringMedia
      ? 'restoring_media'
      : undefined

const finite = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const REMOTE_SOURCES = {
  mic: { kind: 'audio', source: 'remote audio' },
  camera: { kind: 'video', source: 'remote video' },
  screen: { kind: 'video', source: 'remote screen' },
} as const

function remoteTrack(snapshot: CallSnapshot | undefined, participantId: string, source: Source) {
  return snapshot?.participants.find((person) => person.id === participantId)?.[source].track
}

export function deriveQuality(
  snapshot: CallSnapshot | undefined,
  health: readonly MediaHealth[] = [],
): RTCStatsSnapshot['quality'] {
  if (isStopped(snapshot)) return 'unknown'
  if (recoveryOf(snapshot) || health.some((entry) => entry.state === 'exhausted')) return 'critical'
  if (health.some((entry) => entry.state === 'degraded' || entry.state === 'recovering'))
    return 'poor'
  return snapshot!.status === 'joined' ? 'good' : 'unknown'
}

export function deriveLifecycle(
  snapshot: CallSnapshot | undefined,
  health: readonly MediaHealth[] = [],
): string {
  if (isStopped(snapshot)) return 'stopped'
  if (recoveryOf(snapshot)) return 'recovering'
  if (health.some((entry) => entry.state === 'exhausted')) return 'failed'
  if (health.some((entry) => entry.state === 'recovering')) return 'recovering'
  if (health.some((entry) => entry.state === 'degraded')) return 'degraded'
  return snapshot!.status === 'joined' ? 'ready' : 'starting'
}

function transportStateFor(
  snapshot: CallSnapshot | undefined,
): 'closed' | 'connecting' | 'connected' {
  if (isStopped(snapshot)) return 'closed'
  if (recoveryOf(snapshot)) return 'connecting'
  return snapshot!.status === 'joined' ? 'connected' : 'connecting'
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

export function buildStatsSnapshot(
  snapshot: CallSnapshot | undefined,
  health: readonly MediaHealth[],
  transport: TransportMode,
  inboundStats: readonly InboundStats[] | undefined,
  previousSamples: Map<string, CounterSample>,
  now = Date.now(),
): RTCStatsSnapshot {
  if (!snapshot) return { ...EMPTY_SNAPSHOT, timestamp: now }
  const streams: RTCStreamStats[] = []

  for (const { key, kind, source } of LOCAL_SOURCES) {
    const track = snapshot[key].track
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
      const { participantId, source } = entry
      const track = remoteTrack(snapshot, participantId, source)
      const key = `${participantId}:${source}`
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
        id: key,
        direction: 'receive',
        ...REMOTE_SOURCES[source],
        participantId,
        bitrate,
        framesProcessed: entry.framesDecoded,
        ...streamSettings(track),
        paused: entry.paused,
        muted: track?.muted ?? false,
      })
    }
    for (const key of previousSamples.keys()) if (!seen.has(key)) previousSamples.delete(key)
  } else {
    for (const person of snapshot.participants) {
      if (person.isLocal) continue
      for (const source of ['mic', 'camera', 'screen'] as const) {
        const { track } = person[source]
        if (!track) continue
        streams.push({
          id: `${person.id}:${source}`,
          direction: 'receive',
          ...REMOTE_SOURCES[source],
          participantId: person.id,
          ...streamSettings(track),
          paused: !track.enabled,
          muted: track.muted,
        })
      }
    }
  }

  const transportState = transportStateFor(snapshot)
  return {
    timestamp: now,
    quality: deriveQuality(snapshot, health),
    downloadBitrate,
    ...routeFields(transport),
    signalingConnected: snapshot.status === 'joined',
    sendTransportState: transportState,
    receiveTransportState: transportState,
    streams,
  }
}

export function buildCallDiagnostics(
  snapshot: CallSnapshot | undefined,
  transport: TransportMode,
  inboundStats: readonly InboundStats[] | undefined,
): CallDiagnostics {
  return {
    connected: snapshot?.status === 'joined',
    transport: { route: transport, state: transportStateFor(snapshot) },
    audio: inboundStats
      ?.filter((entry) => entry.source === 'mic')
      .map(({ participantId, source, paused }) => {
        const track = remoteTrack(snapshot, participantId, source)
        return {
          participantId,
          paused,
          muted: track?.muted ?? false,
          enabled: track ? track.enabled : null,
          trackState: track?.readyState ?? 'unknown',
        }
      }),
  }
}

export function useDiagnostics(options: {
  client: Ref<Pick<Call, 'diagnostics'> | undefined>
  snapshot: Ref<CallSnapshot | undefined>
  route: Ref<CallRoute>
  active: Ref<boolean>
}) {
  const statsSnapshot = ref<RTCStatsSnapshot>(EMPTY_SNAPSHOT)
  const error = ref<string | null>(null)
  const recoveryTimeline = ref<RecoveryTimelineEntry[]>([])
  const samples = new Map<string, CounterSample>()
  let lastRecovery: string | undefined
  let lastExhausted = false

  const readHealth = () => options.client.value?.diagnostics.health() ?? []
  const lifecycleState = computed(() => deriveLifecycle(options.snapshot.value, readHealth()))
  const readInbound = () => options.client.value?.diagnostics.inboundStats()

  function recordRecovery(state: MeetingRecoveryState, detail?: string) {
    const entry: RecoveryTimelineEntry = { at: new Date().toISOString(), state }
    if (detail) entry.detail = detail
    recoveryTimeline.value = [...recoveryTimeline.value, entry].slice(-RECOVERY_TIMELINE_LIMIT)
  }

  watch(
    options.snapshot,
    (current) => {
      const recovery = recoveryOf(current)
      if (recovery && recovery !== lastRecovery) recordRecovery('reconnecting', recovery)
      else if (!recovery && lastRecovery) recordRecovery('healthy')
      lastRecovery = recovery

      const exhausted = readHealth().some((entry) => entry.state === 'exhausted')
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
          statsSnapshot.value = buildStatsSnapshot(
            options.snapshot.value,
            readHealth(),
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
    const { mic, camera } = options.snapshot.value ?? {}
    const localTracks = [mic?.track, camera?.track].filter((track) => track !== undefined)
    return {
      meetingId,
      networkQuality: deriveQuality(options.snapshot.value, readHealth()),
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
