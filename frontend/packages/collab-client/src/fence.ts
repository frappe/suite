export class RestoreFence {
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly changed: () => void) {}

  get standing() {
    return this.timer !== null
  }

  follow(ms: unknown) {
    if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
      this.hold(ms)
    } else {
      this.lift()
    }
  }

  lift() {
    if (!this.standing) return

    this.clear()
    this.changed()
  }

  close() {
    this.clear()
  }

  private hold(ms: number) {
    const wasStanding = this.standing
    this.clear()
    const lapse = () => {
      this.timer = null
      this.changed()
    }

    this.timer = setTimeout(lapse, ms)
    if (!wasStanding) {
      this.changed()
    }
  }

  private clear() {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
  }
}
