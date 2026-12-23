import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'

import { buildProblemReportMailto } from '../utils/diagnostics/problemReport'
import type { CounterSample } from './callStats'
import {
  buildCallDiagnostics,
  buildPlatformStatsSnapshot,
  derivePlatformLifecycle,
  derivePlatformQuality,
  usePlatformDiagnostics,
} from './platformDiagnostics'
import type { InboundStatEntry, MediaSnapshot, PlatformSession } from './platformSdk'
import type { CallRoute } from './route'

function fakeTrack(kind: 'audio' | 'video'): MediaStreamTrack {
  const settings: MediaTrackSettings =
    kind === 'video' ? { width: 1280, height: 720, frameRate: 30 } : {}
  return Object.setPrototypeOf(
    { kind, enabled: true, muted: false, readyState: 'live', getSettings: () => settings },
    EventTarget.prototype,
  )
}

function makeSnapshot(overrides: Partial<MediaSnapshot> = {}): MediaSnapshot {
  return {
    state: 'joined',
    participants: [
      { connection: 'conn-local', subject: 'user-1', name: 'Local', local: true },
      { connection: 'conn-peer', subject: 'user-2', name: 'Peer' },
    ],
    publications: [
      { id: 'pub-audio', source: 'mic', kind: 'audio', connection: 'conn-peer' },
      { id: 'pub-screen', source: 'screen', kind: 'video', connection: 'conn-peer' },
    ],
    remoteTracks: [
      { id: 'pub-audio', track: fakeTrack('audio'), connection: 'conn-peer' },
      { id: 'pub-screen', track: fakeTrack('video'), connection: 'conn-peer' },
    ],
    localTracks: { mic: fakeTrack('audio'), camera: fakeTrack('video') },
    visibleCameraLimit: 4,
    mediaHealth: [],
    ...overrides,
  }
}

const inbound = (
  producerId: string,
  kind: 'audio' | 'video',
  bytesReceived: number,
  framesDecoded?: number,
): InboundStatEntry => ({
  producerId,
  statsId: `stat-${producerId}`,
  consumerId: `cons-${producerId}`,
  kind,
  active: true,
  packetsReceived: 100,
  framesDecoded,
  totalAudioEnergy: kind === 'audio' ? 0.25 : undefined,
  bytesReceived,
})

const ROUTE: CallRoute = {
  call: 'call-1',
  end_to_end_encrypted: false,
  e2ee_pending: false,
  transport: 'relay-tcp',
  recording: false,
  transcription: false,
  captions: false,
}

describe('platformDiagnostics', () => {
  it.each([
    [undefined, 'unknown', 'stopped'],
    [makeSnapshot(), 'good', 'ready'],
    [
      makeSnapshot({ mediaHealth: [{ id: 'c1', state: 'degraded', attempts: 1 }] }),
      'poor',
      'degraded',
    ],
    [makeSnapshot({ recovery: 'reconnecting' }), 'critical', 'recovering'],
    [
      makeSnapshot({ mediaHealth: [{ id: 'c1', state: 'exhausted', attempts: 3 }] }),
      'critical',
      'failed',
    ],
  ] as const)('derives quality and lifecycle (%#)', (snapshot, quality, lifecycle) => {
    expect(derivePlatformQuality(snapshot)).toBe(quality)
    expect(derivePlatformLifecycle(snapshot)).toBe(lifecycle)
  })

  it('maps tracks, bitrates, honest route fields, and prunes departed consumers', () => {
    const samples = new Map<string, CounterSample>()
    const snapshot = makeSnapshot()
    const first = buildPlatformStatsSnapshot(
      snapshot,
      'relay-tcp',
      [inbound('pub-audio', 'audio', 10_000), inbound('pub-screen', 'video', 50_000, 60)],
      samples,
      1000,
    )
    expect(first).toMatchObject({
      quality: 'good',
      protocol: 'tcp',
      localCandidateType: 'relay',
      downloadBitrate: 0,
    })
    expect(first.remoteCandidateType).toBeUndefined()
    expect(first.uploadBitrate).toBeUndefined()
    expect(first.streams.filter((stream) => stream.direction === 'send')).toHaveLength(2)

    const second = buildPlatformStatsSnapshot(
      snapshot,
      'direct-or-relay',
      [inbound('pub-screen', 'video', 100_000, 90)],
      samples,
      2000,
    )
    expect(second.protocol).toBeUndefined()
    expect(second.localCandidateType).toBeUndefined()
    expect(second.downloadBitrate).toBe(400_000)
    expect([...samples.keys()]).toEqual(['stat-pub-screen'])
    expect(second.streams.find((stream) => stream.source === 'remote screen')).toMatchObject({
      participantId: 'conn-peer',
      bitrate: 400_000,
      framesProcessed: 90,
      width: 1280,
      height: 720,
      fps: 30,
    })
  })

  it('describes the call for a problem report', async () => {
    const diagnostics = buildCallDiagnostics(makeSnapshot(), 'relay-udp', [
      inbound('pub-audio', 'audio', 4000),
    ])
    expect(diagnostics).toEqual({
      connected: true,
      transport: { route: 'relay-udp', state: 'connected' },
      audio: [
        {
          participantId: 'conn-peer',
          paused: false,
          muted: false,
          enabled: true,
          trackState: 'live',
        },
      ],
    })

    const decoded = decodeURIComponent(
      await buildProblemReportMailto({
        meetingId: 'meet-123',
        networkQuality: 'good',
        diagnostics,
      }),
    )
    expect(decoded).toContain('Meeting ID: meet-123')
    expect(decoded).toContain('From conn-peer: enabled, live; paused=false; muted=false')
  })

  it('polls inboundStats when active and records recovery and exhaustion transitions', async () => {
    const inboundStats = vi.fn<() => Promise<readonly InboundStatEntry[]>>().mockResolvedValue([])
    const client = ref<Pick<PlatformSession, 'inboundStats'> | undefined>({ inboundStats })
    const snapshot = ref<MediaSnapshot | undefined>(makeSnapshot())
    const route = ref<CallRoute>(ROUTE)
    const active = ref(true)

    const scope = effectScope()
    const diagnostics = scope.run(() =>
      usePlatformDiagnostics({ client, snapshot, route, active }),
    )!
    await nextTick()
    expect(inboundStats).toHaveBeenCalledTimes(1)
    expect(diagnostics.statsSource.snapshot.value.quality).toBe('good')

    snapshot.value = makeSnapshot({ recovery: 'ice_restart' })
    await nextTick()
    snapshot.value = makeSnapshot({ recovery: undefined })
    await nextTick()
    snapshot.value = makeSnapshot({ mediaHealth: [{ id: 'c1', state: 'exhausted', attempts: 3 }] })
    await nextTick()
    snapshot.value = makeSnapshot({ mediaHealth: [] })
    await nextTick()

    expect(diagnostics.statsSource.recoveryTimeline.value.map((entry) => entry.state)).toEqual([
      'reconnecting',
      'healthy',
      'failed',
      'healthy',
    ])
    scope.stop()
  })
})
