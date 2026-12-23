import { afterEach, expect, it, vi } from 'vitest'

import type { CallDiagnostics } from '../../media/callStats'
import { buildProblemReportMailto, openProblemReportEmail } from './problemReport'

vi.mock('./consoleBuffer', () => ({
  getConsoleLogLines: () =>
    Array.from({ length: 20 }, (_, index) => `log-${index} ${'details '.repeat(30)}`),
  getConsoleLogSummary: () => ({ total: 20, error: 0, warn: 0 }),
}))

const diagnostics: CallDiagnostics = {
  connected: true,
  transport: { route: 'relay-udp', state: 'connected' },
  audio: [
    { participantId: 'Tanmoy', paused: true, muted: false, enabled: true, trackState: 'live' },
  ],
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('keeps the incoming audio state and trims logs to the encoded URI budget', async () => {
  const url = await buildProblemReportMailto({
    meetingId: 'room',
    diagnostics,
  })
  const body = new URL(url).searchParams.get('body')!
  expect(body).toContain('From Tanmoy: enabled, live; paused=true; muted=false')
  expect(body).toContain('[Report shortened to fit email link]')
  expect(body).not.toContain('log-19')
  expect(body).not.toContain('JSON')
  expect(url.length).toBeLessThanOrEqual(2000)
})

it('opens an email containing the summary without downloading a file', async () => {
  const location = {
    href: 'https://meet.example/room',
    hostname: 'meet.example',
  }
  vi.stubGlobal('window', { location })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click')
  await openProblemReportEmail({ meetingId: 'room', diagnostics })
  expect(new URL(location.href).searchParams.get('body')).toContain('From Tanmoy')
  expect(click).not.toHaveBeenCalled()
})

it('bounds escaped Unicode and handles a call without audio samples', async () => {
  vi.stubGlobal('window', {
    location: {
      href: `https://meet.example/${'🎤'.repeat(1000)}`,
      hostname: 'meet.example',
    },
  })
  const url = await buildProblemReportMailto({
    meetingId: 'room',
    diagnostics: { ...diagnostics, audio: undefined },
  })
  expect(new URL(url).searchParams.get('body')).toContain('no samples captured')
  expect(url.length).toBeLessThanOrEqual(2000)
})
