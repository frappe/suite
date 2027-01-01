import type { Chime } from './meetingChimes'

type Voice = 'mallet' | 'marimba' | 'kalimba'
type Note = [frequency: number, startsAt: number, ring: number, level: number]
type Partial = [ratio: number, level: number, attack: number, duration: number]

const E4 = 329.63
const A4 = 440
const B4 = 493.88
const CS5 = 554.37
const E5 = 659.25

const MASTER_LEVEL = 0.3
const HARSHNESS_CUTOFF_HZ = 4200
const NOTE_SECONDS = 0.3
const LEAD_SECONDS = 0.02
const RESUME_TIMEOUT_MS = 500
const SILENCE = 0.0001

const VOICES: Record<Voice, { gain: number; partials: Partial[] }> = {
  mallet: {
    gain: 1.17,
    partials: [
      [1, 1, 0.006, 1],
      [2, 0.18, 0.006, 0.66],
      [3, 0.05, 0.006, 0.52],
    ],
  },
  marimba: {
    gain: 1.32,
    partials: [
      [1, 1, 0.004, 0.8],
      [3.93, 0.1, 0.002, 0.15],
    ],
  },
  kalimba: {
    gain: 1.04,
    partials: [
      [1, 1, 0.004, 1.3],
      [5.4, 0.12, 0.002, 0.12],
      [2, 0.08, 0.006, 0.5],
    ],
  },
}

const TUNES: Record<Chime, { voice: Voice; notes: Note[] }> = {
  chat: { voice: 'mallet', notes: [[E5, 0, 0.65, 0.24]] },
  hand: {
    voice: 'marimba',
    notes: [
      [A4, 0, 0.8, 0.27],
      [B4, 0.11, 0.9, 0.25],
    ],
  },
  join: {
    voice: 'marimba',
    notes: [
      [E4, 0, 1, 0.3],
      [B4, 0.13, 1.4, 0.3],
    ],
  },
  lobby: {
    voice: 'kalimba',
    notes: [
      [A4, 0, 0.7, 0.45],
      [A4, 0.15, 0.7, 0.45],
      [E5, 0.36, 1.6, 0.42],
    ],
  },
  admitted: {
    voice: 'kalimba',
    notes: [
      [A4, 0, 1, 0.33],
      [CS5, 0.1, 1, 0.33],
      [E5, 0.2, 1.9, 0.33],
    ],
  },
  recordingOn: {
    voice: 'kalimba',
    notes: [
      [A4, 0, 1, 0.32],
      [E5, 0.18, 1.4, 0.3],
    ],
  },
  recordingOff: {
    voice: 'kalimba',
    notes: [
      [E5, 0, 1, 0.32],
      [A4, 0.18, 1.4, 0.3],
    ],
  },
}

function strike(context: AudioContext, output: AudioNode, chime: Chime) {
  const { voice, notes } = TUNES[chime]
  const { gain, partials } = VOICES[voice]
  const start = context.currentTime + LEAD_SECONDS
  for (const [frequency, startsAt, ring, level] of notes) {
    for (const [ratio, partialLevel, attack, duration] of partials) {
      const at = start + startsAt
      const end = at + NOTE_SECONDS * ring * duration
      const oscillator = context.createOscillator()
      const envelope = context.createGain()
      oscillator.frequency.value = frequency * ratio
      envelope.gain.setValueAtTime(SILENCE, at)
      envelope.gain.exponentialRampToValueAtTime(level * gain * partialLevel, at + attack)
      envelope.gain.exponentialRampToValueAtTime(SILENCE, end)
      oscillator.connect(envelope).connect(output)
      oscillator.start(at)
      oscillator.stop(end)
    }
  }
}

export function createChimePlayer(speakerId: () => string) {
  let context: AudioContext | null = null
  let output: AudioNode | null = null
  let sink = ''
  let closed = false

  function open() {
    const opened = new AudioContext()
    const filter = opened.createBiquadFilter()
    const master = opened.createGain()
    filter.type = 'lowpass'
    filter.frequency.value = HARSHNESS_CUTOFF_HZ
    master.gain.value = MASTER_LEVEL
    filter.connect(master).connect(opened.destination)
    context = opened
    output = filter
    return opened
  }

  const unlock = () => {
    if (closed || typeof AudioContext === 'undefined') return
    try {
      const target = context ?? open()
      if (target.state !== 'running') void target.resume().catch(() => {})
    } catch (error) {
      console.warn('Could not prepare meeting chimes:', error)
    }
  }
  document.addEventListener('click', unlock, true)
  document.addEventListener('keydown', unlock, true)

  async function useSpeaker(target: AudioContext) {
    const wanted = speakerId()
    if (wanted === sink || !target.setSinkId) return
    await target.setSinkId(wanted).then(
      () => {
        sink = wanted
      },
      async () => {
        if (!sink) return
        await target.setSinkId?.('')
        sink = ''
      },
    )
  }

  return {
    async play(chime: Chime) {
      if (closed || typeof AudioContext === 'undefined') return
      try {
        const target = context ?? open()
        await useSpeaker(target)
        if (target.state !== 'running') {
          await Promise.race([
            target.resume().catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, RESUME_TIMEOUT_MS)),
          ])
        }
        if (!closed && output && target.state === 'running') strike(target, output, chime)
      } catch (error) {
        console.warn('Could not play a meeting chime:', error)
      }
    },
    close() {
      closed = true
      document.removeEventListener('click', unlock, true)
      document.removeEventListener('keydown', unlock, true)
      void context?.close().catch(() => {})
    },
  }
}
