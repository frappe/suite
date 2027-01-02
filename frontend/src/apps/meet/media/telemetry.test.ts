import { CallError } from '@frappe/finch'
import * as Sentry from '@sentry/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { callSnapshot, person } from './callFixtures'
import { CallTelemetry } from './telemetry'

const scope = vi.hoisted(() => ({ setTag: vi.fn(), setContext: vi.fn() }))
vi.mock('@sentry/vue', () => ({
  addBreadcrumb: vi.fn(),
  captureException: vi.fn(),
  setContext: vi.fn(),
  withScope: vi.fn((cb: (s: typeof scope) => void) => cb(scope)),
}))

const create = (now?: () => number) =>
  new CallTelemetry(
    () => ({ meetingId: 'meet-1', callId: 'call-1', transport: 'direct-or-relay' }),
    now,
  )

const track = (kind: 'audio' | 'video') =>
  // SAFETY: Telemetry only reads `track.kind` on remote track entries.
  ({ kind }) as MediaStreamTrack

describe('CallTelemetry', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reports failed joins to Sentry with backend=flock and join duration', () => {
    let now = 100
    const telemetry = create(() => now)
    telemetry.startJoin()
    now = 450
    const err = Object.assign(new Error('TURN unavailable'), { code: 'turn_unavailable' })
    telemetry.recordJoinFailure(err)

    expect(scope.setTag).toHaveBeenCalledWith('backend', 'flock')
    expect(scope.setTag).toHaveBeenCalledWith('meet.phase', 'join')
    expect(scope.setTag).toHaveBeenCalledWith('meet.error_code', 'turn_unavailable')
    expect(scope.setContext).toHaveBeenCalledWith(
      'meet',
      expect.objectContaining({
        backend: 'flock',
        meetingId: 'meet-1',
        callId: 'call-1',
        joinTimeMs: 350,
      }),
    )
    expect(Sentry.captureException).toHaveBeenCalledWith(err)
  })

  it('records join time, first remote media (ignoring screen share), recovery, and media health', () => {
    let now = 1000
    const telemetry = create(() => now)
    telemetry.startJoin()
    now = 1280
    telemetry.recordJoinSuccess()
    expect(Sentry.setContext).toHaveBeenCalledWith(
      'meet',
      expect.objectContaining({ backend: 'flock', joinTimeMs: 280 }),
    )

    now = 1520
    telemetry.observeSnapshot(
      callSnapshot({
        participants: [
          person('peer', {
            mic: { muted: false, track: track('audio') },
            screen: { enabled: true, track: track('video') },
          }),
        ],
      }),
      [
        { participantId: 'peer', source: 'camera', state: 'healthy', attempts: 0 },
        { participantId: 'peer', source: 'mic', state: 'degraded', attempts: 2 },
      ],
    )
    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'first_remote_media',
        data: { backend: 'flock', media: 'audio', durationMs: 520 },
      }),
    )
    expect(Sentry.addBreadcrumb).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ media: 'video' }) }),
    )
    expect(Sentry.setContext).toHaveBeenCalledWith('meet_media_health', {
      backend: 'flock',
      total: 2,
      healthy: 1,
      degraded: 1,
      recovering: 0,
      exhausted: 0,
      attempts: 2,
    })

    now = 2000
    telemetry.observeSnapshot(callSnapshot({ status: 'reconnecting' }))
    now = 2600
    telemetry.observeSnapshot(callSnapshot())
    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'recovery_complete',
        data: { backend: 'flock', outcome: 'success', durationMs: 600 },
      }),
    )

    telemetry.reset()
    expect(Sentry.setContext).toHaveBeenCalledWith('meet', null)
    expect(Sentry.setContext).toHaveBeenCalledWith('meet_media_health', null)
  })

  it('skips expected close codes, ignores non-fatal snapshot errors, and captures fatal/processor errors once', () => {
    const telemetry = create()
    telemetry.recordSessionCloseError(Object.assign(new Error('removed'), { code: 'removed' }))
    telemetry.observeSnapshot(
      callSnapshot({ error: new CallError('permission_denied', 'mic denied') }),
    )
    expect(Sentry.captureException).not.toHaveBeenCalled()

    const fatal = Object.assign(new Error('ice failed'), { code: 'ice_refresh_failed' })
    telemetry.recordSessionCloseError(fatal)
    telemetry.recordSessionCloseError(fatal)
    expect(Sentry.captureException).toHaveBeenCalledTimes(1)

    const procCause = new Error('processor crashed')
    telemetry.recordProcessorFailure({ source: 'camera', cause: procCause })
    expect(Sentry.captureException).toHaveBeenCalledWith(procCause)
    expect(scope.setTag).toHaveBeenCalledWith('meet.phase', 'processor')
  })
})
