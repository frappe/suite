import { fromPartial } from '@total-typescript/shoehorn'
import { describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref, shallowRef } from 'vue'

import { buildProblemReportMailto } from '../utils/diagnostics/problemReport'
import { callSnapshot, person } from './callFixtures'
import type { CounterSample } from './callStats'
import {
  buildCallDiagnostics,
  buildStatsSnapshot,
  deriveLifecycle,
  deriveQuality,
  useDiagnostics,
} from './diagnostics'
import type { CallRoute } from './route'
import type { Call, CallSnapshot, InboundStats, MediaHealth, Source } from './sdk'

function fakeTrack(kind: 'audio' | 'video'): MediaStreamTrack {
  const settings: MediaTrackSettings =
    kind === 'video' ? { width: 1280, height: 720, frameRate: 30 } : {}
  return Object.setPrototypeOf(
    { kind, enabled: true, muted: false, readyState: 'live', getSettings: () => settings },
    EventTarget.prototype,
  )
}

function makeSnapshot(overrides: Partial<CallSnapshot> = {}): CallSnapshot {
  const on = (kind: 'audio' | 'video') => ({
    enabled: true,
    pending: false,
    track: fakeTrack(kind),
  })
  return callSnapshot({
    participants: [
      person('conn-local', { isLocal: true }),
      person('conn-peer', {
        mic: { muted: false, track: fakeTrack('audio') },
        screen: { enabled: true, track: fakeTrack('video') },
      }),
    ],
    mic: { ...on('audio'), muted: false },
    camera: on('video'),
    ...overrides,
  })
}

const health = (state: MediaHealth['state']): MediaHealth[] => [
  { participantId: 'conn-peer', source: 'mic', state, attempts: 1 },
]

const inbound = (source: Source, bytesReceived: number, framesDecoded?: number): InboundStats => ({
  participantId: 'conn-peer',
  source,
  paused: false,
  packetsReceived: 100,
  framesDecoded,
  totalAudioEnergy: source === 'mic' ? 0.25 : undefined,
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

describe('diagnostics', () => {
  it.each([
    [undefined, [], 'unknown', 'stopped'],
    [makeSnapshot(), [], 'good', 'ready'],
    [makeSnapshot(), health('degraded'), 'poor', 'degraded'],
    [makeSnapshot({ status: 'reconnecting' }), [], 'critical', 'recovering'],
    [makeSnapshot(), health('exhausted'), 'critical', 'failed'],
  ] as const)('derives quality and lifecycle (%#)', (snapshot, state, quality, lifecycle) => {
    expect(deriveQuality(snapshot, state)).toBe(quality)
    expect(deriveLifecycle(snapshot, state)).toBe(lifecycle)
  })

  it('maps tracks, bitrates, honest route fields, and prunes departed consumers', () => {
    const samples = new Map<string, CounterSample>()
    const snapshot = makeSnapshot()
    const first = buildStatsSnapshot(
      snapshot,
      [],
      'relay-tcp',
      [inbound('mic', 10_000), inbound('screen', 50_000, 60)],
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

    const second = buildStatsSnapshot(
      snapshot,
      [],
      'direct-or-relay',
      [inbound('screen', 100_000, 90)],
      samples,
      2000,
    )
    expect(second.protocol).toBeUndefined()
    expect(second.localCandidateType).toBeUndefined()
    expect(second.downloadBitrate).toBe(400_000)
    expect([...samples.keys()]).toEqual(['conn-peer:screen'])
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
    const diagnostics = buildCallDiagnostics(makeSnapshot(), 'relay-udp', [inbound('mic', 4000)])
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
    const inboundStats = vi.fn<() => Promise<readonly InboundStats[]>>().mockResolvedValue([])
    let state: MediaHealth[] = []
    const client = shallowRef(
      fromPartial<Call>({ diagnostics: { inboundStats, health: () => state } }),
    )
    const snapshot = shallowRef<CallSnapshot | undefined>(makeSnapshot())
    const route = ref<CallRoute>(ROUTE)
    const active = ref(true)

    const scope = effectScope()
    const diagnostics = scope.run(() => useDiagnostics({ client, snapshot, route, active }))!
    await nextTick()
    expect(inboundStats).toHaveBeenCalledTimes(1)
    expect(diagnostics.statsSource.snapshot.value.quality).toBe('good')

    snapshot.value = makeSnapshot({ connection: { quality: 'poor', isRestoringMedia: true } })
    await nextTick()
    snapshot.value = makeSnapshot()
    await nextTick()
    state = health('exhausted')
    snapshot.value = makeSnapshot()
    await nextTick()
    state = []
    snapshot.value = makeSnapshot()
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
