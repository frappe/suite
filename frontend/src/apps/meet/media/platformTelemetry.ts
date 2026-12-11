import * as Sentry from '@sentry/vue'

import type { LocalInput, MediaHealthEntry, MediaSnapshot } from './platformSdk'

interface MediaHealthSummary {
  total: number
  healthy: number
  degraded: number
  recovering: number
  exhausted: number
  attempts: number
}

interface PlatformTelemetryContext {
  meetingId: string
  callId: string | null
  transport: string
}

type BreadcrumbData = Partial<PlatformTelemetryContext & MediaHealthSummary> & {
  durationMs?: number
  media?: 'audio' | 'video'
  state?: string
  reason?: string
  outcome?: 'success'
}

const BACKEND = 'flock' as const
const MAX_DURATION_MS = 300_000
const EXPECTED_CLOSE_CODES = new Set([
  'removed',
  'banned',
  'session_ended',
  'room_ended',
  'attachment_replaced',
  'authority_closed',
  'authority_expired',
  'identity_in_use',
  'room_full',
  'room_busy',
  'replacement_unavailable',
])

export const errorCodeOf = (cause: unknown): string =>
  cause && typeof cause === 'object' && 'code' in cause && typeof cause.code === 'string'
    ? cause.code
    : ''

function summarizeHealth(entries: readonly MediaHealthEntry[]): MediaHealthSummary {
  const summary: MediaHealthSummary = {
    total: entries.length,
    healthy: 0,
    degraded: 0,
    recovering: 0,
    exhausted: 0,
    attempts: 0,
  }
  for (const entry of entries) {
    if (entry.state !== 'checking' && entry.state !== 'unknown') summary[entry.state] += 1
    if (Number.isFinite(entry.attempts)) summary.attempts += entry.attempts
  }
  return summary
}

export class PlatformTelemetry {
  private joinStartedAt: number | null = null
  private recoveryStartedAt: number | null = null
  private lastRecovery: string | undefined
  private lastHealthKey = ''
  private lastError: unknown
  private lastProcessorError: unknown
  private readonly firstMedia = new Set<'audio' | 'video'>()

  constructor(
    private readonly context: () => PlatformTelemetryContext,
    private readonly now: () => number = () => performance.now(),
  ) {}

  startJoin(): void {
    this.joinStartedAt = this.now()
    this.recoveryStartedAt = null
    this.lastRecovery = undefined
    this.lastHealthKey = ''
    this.lastError = undefined
    this.lastProcessorError = undefined
    this.firstMedia.clear()
    this.crumb('join_started', this.context())
  }

  recordJoinSuccess(): void {
    const durationMs = this.elapsed(this.joinStartedAt)
    const ctx = this.context()
    Sentry.setContext('meet', { backend: BACKEND, ...ctx, joinTimeMs: durationMs })
    this.crumb('join_time', { ...ctx, durationMs })
  }

  recordJoinFailure(cause: unknown): void {
    this.lastError = cause
    const durationMs = this.elapsed(this.joinStartedAt)
    this.captureError(cause, 'join', errorCodeOf(cause), { joinTimeMs: durationMs })
  }

  recordSessionCloseError(cause: unknown): void {
    if (!cause || cause === this.lastError) return
    this.lastError = cause
    const code = errorCodeOf(cause)
    if (!EXPECTED_CLOSE_CODES.has(code)) this.captureError(cause, 'session', code)
  }

  reset(): void {
    this.recoveryStartedAt = null
    this.lastRecovery = undefined
    this.lastHealthKey = ''
    Sentry.setContext('meet', null)
    Sentry.setContext('meet_media_health', null)
  }

  observeSnapshot(snapshot: MediaSnapshot): void {
    if (snapshot.state === 'joined') {
      const screenIds = new Set(
        snapshot.publications.filter((p) => p.source === 'screen').map((p) => p.id),
      )
      for (const item of snapshot.remoteTracks) {
        if (screenIds.has(item.id)) continue
        const kind = item.track.kind
        if ((kind !== 'audio' && kind !== 'video') || this.firstMedia.has(kind)) continue
        this.firstMedia.add(kind)
        this.crumb('first_remote_media', {
          media: kind,
          durationMs: this.elapsed(this.joinStartedAt),
        })
      }
    }
    this.observeRecovery(snapshot.recovery)
    if (snapshot.mediaHealth?.length) this.observeMediaHealth(snapshot.mediaHealth)
    if (snapshot.processorError && snapshot.processorError !== this.lastProcessorError) {
      this.lastProcessorError = snapshot.processorError
      this.captureError(snapshot.processorError.cause, 'processor', snapshot.processorError.code, {
        source: snapshot.processorError.source,
      })
    }
  }

  private observeRecovery(next: string | undefined): void {
    if (next === this.lastRecovery) return
    this.lastRecovery = next
    if (next === 'recovering' || next === 'media_pending') {
      this.recoveryStartedAt ??= this.now()
      this.crumb('recovery_state', { state: next }, 'warning')
    } else if (next === 'exhausted' || next === 'authority_required') {
      const durationMs =
        this.recoveryStartedAt !== null ? this.elapsed(this.recoveryStartedAt) : undefined
      this.recoveryStartedAt = null
      this.crumb('recovery_exhausted', { reason: next, durationMs }, 'error')
    } else if (next === undefined && this.recoveryStartedAt !== null) {
      const durationMs = this.elapsed(this.recoveryStartedAt)
      this.recoveryStartedAt = null
      this.crumb('recovery_complete', { outcome: 'success', durationMs })
    }
  }

  private observeMediaHealth(entries: readonly MediaHealthEntry[]): void {
    const summary = summarizeHealth(entries)
    const key = `${summary.total}:${summary.healthy}:${summary.degraded}:${summary.recovering}:${summary.exhausted}:${summary.attempts}`
    if (key === this.lastHealthKey) return
    this.lastHealthKey = key
    Sentry.setContext('meet_media_health', { backend: BACKEND, ...summary })
    const level =
      summary.exhausted > 0
        ? 'error'
        : summary.degraded > 0 || summary.recovering > 0
          ? 'warning'
          : 'info'
    this.crumb('media_health', summary, level)
  }

  private captureError(
    cause: unknown,
    phase: 'join' | 'session' | 'processor',
    errorCode: string,
    extra: { joinTimeMs?: number; source?: LocalInput } = {},
  ): void {
    const ctx = this.context()
    Sentry.withScope((scope) => {
      scope.setTag('backend', BACKEND)
      scope.setTag('meet.phase', phase)
      scope.setTag('meet.transport', ctx.transport)
      if (errorCode) scope.setTag('meet.error_code', errorCode)
      scope.setContext('meet', {
        backend: BACKEND,
        ...ctx,
        errorCode: errorCode || undefined,
        ...extra,
      })
      Sentry.captureException(cause instanceof Error ? cause : new Error(String(cause)))
    })
  }

  private crumb(message: string, data: BreadcrumbData, level: Sentry.SeverityLevel = 'info'): void {
    Sentry.addBreadcrumb({
      category: 'meet.telemetry',
      message,
      level,
      data: { backend: BACKEND, ...data },
    })
  }

  private elapsed(startedAt: number | null): number {
    return startedAt === null
      ? 0
      : Math.max(0, Math.min(MAX_DURATION_MS, Math.round(this.now() - startedAt)))
  }
}
