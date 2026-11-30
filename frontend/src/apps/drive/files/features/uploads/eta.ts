import { translate as __ } from '@/platform/translation'

const FADE_MS = 10_000
const SETTLE_MS = 5_000
const STALL_MS = 30_000
const STEADY_MS = 5_000

export interface UploadSample {
  sent: number
  total: number
  at: number
}

export class TimeLeft {
  private rate: number | null = null
  private samples = 0
  private startedAt: number | null = null
  private last: UploadSample | null = null
  private movedAt = 0
  private shown: { text: string; at: number } | null = null

  constructor(private readonly locale?: string) {}

  update(sample: UploadSample): string | null {
    const last = this.last
    this.last = sample
    if (!last || this.startedAt === null) {
      this.startedAt = sample.at
      this.movedAt = sample.at
      return this.show(null, sample.at)
    }
    const moved = sample.sent - last.sent
    if (moved > 0 && sample.total === last.total) this.addRate(moved, sample.at - this.movedAt)
    if (moved > 0) this.movedAt = sample.at
    if (
      this.rate === null ||
      this.samples < 2 ||
      sample.at - this.startedAt < SETTLE_MS ||
      sample.at - this.movedAt >= STALL_MS
    )
      return this.show(null, sample.at)
    const seconds = Math.max(sample.total - sample.sent, 0) / this.rate
    return this.show(formatTimeLeft(seconds, this.locale), sample.at)
  }

  reset() {
    this.rate = null
    this.samples = 0
    this.startedAt = null
    this.last = null
    this.shown = null
  }

  private addRate(bytes: number, ms: number) {
    if (ms <= 0) return
    const rate = (bytes / ms) * 1000
    const weight = 1 - Math.exp(-ms / FADE_MS)
    this.rate = this.rate === null ? rate : this.rate + weight * (rate - this.rate)
    this.samples += 1
  }

  private show(text: string | null, at: number): string | null {
    if (text === null) {
      this.shown = null
      return null
    }
    if (!this.shown || (this.shown.text !== text && at - this.shown.at >= STEADY_MS))
      this.shown = { text, at }
    return this.shown.text
  }
}

export function formatTimeLeft(seconds: number, locale?: string): string {
  const minutes = Math.round(seconds / 60)
  if (seconds < 60) return __('Less than a minute left')
  if (minutes < 60) return __('About {0} left', [inUnit(minutes, 'minute', locale)])
  return __('About {0} left', [inUnit(Math.round(seconds / 3600), 'hour', locale)])
}

function inUnit(value: number, unit: 'minute' | 'hour', locale?: string): string {
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(value)
}
