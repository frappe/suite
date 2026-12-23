import type { CallDiagnostics, RecoveryTimelineEntry } from '../../media/callStats'
import { getConsoleLogLines, getConsoleLogSummary } from './consoleBuffer'

type BuildProblemReportMailtoOptions = {
  meetingId: string
  networkQuality?: string
  localStream?: MediaStream | null
  diagnostics: CallDiagnostics
  consoleLogLimit?: number
  recoveryTimeline?: RecoveryTimelineEntry[]
}

const MAX_MAILTO_CHARS = 2000

function audioSummary(audio: CallDiagnostics['audio']): string[] {
  if (!audio) return ['', 'Audio diagnosis: no samples captured']
  return [
    '',
    'Audio diagnosis:',
    ...(audio.length ? [] : ['No audio streams sampled']),
    ...audio.map(
      (stream) =>
        `From ${stream.participantId || 'unknown'}: ${stream.enabled === null ? 'enabled unknown' : stream.enabled ? 'enabled' : 'disabled'}, ${stream.trackState}; paused=${stream.paused}; muted=${stream.muted}`,
    ),
  ]
}

export async function buildProblemReportMailto(
  options: BuildProblemReportMailtoOptions,
): Promise<string> {
  const {
    meetingId,
    networkQuality,
    localStream = null,
    diagnostics,
    consoleLogLimit = 40,
    recoveryTimeline = [],
  } = options

  const localAudioTrack = localStream?.getAudioTracks?.()?.[0]
  const localVideoTrack = localStream?.getVideoTracks?.()?.[0]
  const reportTime = new Date().toISOString()
  const siteDomain = window.location.hostname || 'unknown-site'
  const subject = `[Meet] Issue report - ${Array.from(siteDomain).slice(0, 80).join('')}`
  const consoleLogLines = getConsoleLogLines(consoleLogLimit)
  const consoleSummary = getConsoleLogSummary()
  const consoleHeader = `Console logs (last ${consoleLogLines.length}):`
  const recoveryHeader = `Recovery timeline (last ${recoveryTimeline.length}):`

  const bodyLines = [
    'Hi,',
    '',
    'I am reporting an issue from Frappe Meet.',
    '',
    'Please describe what happened:',
    '- Expected:',
    '- Actual:',
    '- Steps to reproduce:',
    '',
    `- Meeting ID: ${meetingId}`,
    `- Timestamp: ${reportTime}`,
    ...audioSummary(diagnostics.audio),
    '',
    'Diagnostic snapshot:',
    `- URL: ${window.location.href}`,
    `- User agent: ${navigator.userAgent}`,
    `- Online: ${navigator.onLine}`,
    `- Connection status: ${diagnostics.connected ? 'connected' : 'disconnected'}`,
    `- Transport: ${diagnostics.transport.state} (${diagnostics.transport.route})`,
    `- Meeting network quality: ${networkQuality || 'unknown'}`,
    `- Local audio track: ${localAudioTrack?.readyState || 'none'}`,
    `- Local video track: ${localVideoTrack?.readyState || 'none'}`,
    `- Console logs captured: ${consoleSummary.total}`,
    `- Console errors/warnings: ${consoleSummary.error}/${consoleSummary.warn}`,
    '',
    recoveryHeader,
    ...recoveryTimeline.map(
      (entry) => `- ${entry.at}: ${entry.state}${entry.detail ? ` (${entry.detail})` : ''}`,
    ),
    '',
    consoleHeader,
    ...consoleLogLines,
    '',
  ]

  const prefix = `mailto:?to=meet@frappe.io&subject=${encodeURIComponent(subject)}&body=`
  const encode = (lines: string[]) => prefix + encodeURIComponent(lines.join('\n'))
  const omitted = '[Report shortened to fit email link]'
  if (encode(bodyLines).length <= MAX_MAILTO_CHARS) return encode(bodyLines)
  while (bodyLines.length && encode([...bodyLines, omitted]).length > MAX_MAILTO_CHARS) {
    bodyLines.pop()
  }
  return encode([...bodyLines, omitted])
}

export async function openProblemReportEmail(
  options: BuildProblemReportMailtoOptions,
): Promise<void> {
  const mailto = await buildProblemReportMailto(options)
  window.location.href = mailto
}
