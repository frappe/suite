import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { createMeetingChimes, type Chime, type MeetingSituation } from './meetingChimes'

const SECOND = 1000
let away = false
let hidden = false

beforeEach(() => {
  away = false
  hidden = false
  vi.useFakeTimers()
  vi.spyOn(document, 'hasFocus').mockImplementation(() => !away)
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function meeting(initial: Partial<MeetingSituation> = {}, muted: Chime[] = []) {
  const heard: Chime[] = []
  const chimes = createMeetingChimes({
    play: (chime) => heard.push(chime),
    isEnabled: (chime) => !muted.includes(chime),
  })
  let situation: MeetingSituation = {
    state: 'joined',
    recovering: false,
    participants: 3,
    company: ['ana'],
    presenting: false,
    managing: false,
    waiting: [],
    recording: false,
    ...initial,
  }
  const change = (next: Partial<MeetingSituation>) => {
    situation = { ...situation, ...next }
    chimes.update(situation)
  }
  change({})
  onTestFinished(() => chimes.dispose())
  return { chimes, heard, change }
}

const wait = (seconds: number) => vi.advanceTimersByTime(seconds * SECOND)

describe('meeting chimes', () => {
  it('chimes once per chat conversation', () => {
    const { chimes, heard } = meeting()
    for (let message = 0; message < 6; message++) {
      chimes.chatArrived()
      wait(20)
    }
    expect(heard).toEqual(['chat'])
    wait(10)
    chimes.chatArrived()
    expect(heard).toEqual(['chat', 'chat'])
  })

  it('drops routine sounds that follow each other closely instead of queueing them', () => {
    const { chimes, heard } = meeting({ managing: true })
    chimes.chatArrived()
    wait(9)
    chimes.handRaised()
    wait(60)
    expect(heard).toEqual(['chat'])
    chimes.handRaised()
    expect(heard).toEqual(['chat', 'hand'])
  })

  it('rings raised hands only for people hosting or presenting', () => {
    const { chimes, heard, change } = meeting()
    chimes.handRaised()
    expect(heard).toEqual([])
    change({ presenting: true })
    chimes.handRaised()
    expect(heard).toEqual(['hand'])
  })

  it('silences chat and spaces out hands and lobby knocks in a busy meeting', () => {
    const { chimes, heard, change } = meeting({ managing: true, participants: 16 })
    chimes.chatArrived()
    chimes.handRaised()
    wait(30)
    chimes.handRaised()
    expect(heard).toEqual(['hand'])
    wait(30)
    chimes.handRaised()
    expect(heard).toEqual(['hand', 'hand'])
    change({ waiting: ['ana'] })
    wait(15)
    change({ waiting: ['ana', 'ben'] })
    expect(heard).toEqual(['hand', 'hand', 'lobby'])
  })

  it('keeps chat and joins silent while you present', () => {
    const { chimes, heard, change } = meeting({ presenting: true, company: [] })
    chimes.chatArrived()
    change({ company: ['ana'] })
    expect(heard).toEqual([])
  })

  it('knocks for hosts and reminds them once when they are in another tab', () => {
    const { heard, change } = meeting({ managing: true })
    change({ waiting: ['ana'] })
    expect(heard).toEqual(['lobby'])
    away = true
    wait(20)
    expect(heard).toEqual(['lobby', 'lobby'])
    wait(300)
    expect(heard).toHaveLength(2)
  })

  it('does not remind a host who is looking or has let everyone in', () => {
    const { heard, change } = meeting({ managing: true })
    change({ waiting: ['ana'] })
    wait(20)
    change({ waiting: [] })
    change({ waiting: ['ben'] })
    wait(5)
    change({ waiting: [] })
    away = true
    wait(60)
    expect(heard).toEqual(['lobby', 'lobby'])
  })

  it('does not knock for participants who cannot admit people', () => {
    const { heard, change } = meeting()
    change({ waiting: ['ana'] })
    expect(heard).toEqual([])
  })

  it('tells a waiting guest they are in, but not someone who joined directly', () => {
    const direct = meeting({ state: 'connecting' })
    direct.change({ state: 'joined' })
    expect(direct.heard).toEqual([])
    const guest = meeting({ state: 'waiting' })
    guest.change({ state: 'connecting' })
    guest.change({ state: 'joined' })
    expect(guest.heard).toEqual(['admitted'])
  })

  it('rings when the first person joins you, not for later people or a quick rejoin', () => {
    const { heard, change } = meeting({ company: [], participants: 1 })
    change({ company: ['ana'], participants: 2 })
    wait(60)
    change({ participants: 3 })
    change({ company: [], participants: 1 })
    wait(5)
    change({ company: ['ana'], participants: 2 })
    expect(heard).toEqual(['join'])
    wait(60)
    change({ company: [], participants: 1 })
    wait(60)
    change({ company: ['ana'], participants: 2 })
    expect(heard).toEqual(['join', 'join'])
  })

  it('marks recording changes from the moment you join but not what was already happening', () => {
    const { heard, change } = meeting({
      state: 'connecting',
      participants: 0,
      company: [],
      recording: true,
    })
    change({ state: 'joined' })
    change({ participants: 2, company: ['ana'] })
    expect(heard).toEqual([])
    change({ recording: false })
    change({ recording: true })
    expect(heard).toEqual(['recordingOff', 'recordingOn'])
  })

  it('rings for someone who joins right after you enter an empty meeting', () => {
    const { heard, change } = meeting({ participants: 0, company: [] })
    change({ participants: 1 })
    wait(1)
    change({ participants: 2, company: ['ana'] })
    expect(heard).toEqual(['join'])
  })

  it.each([
    [3, 10],
    [16, 60],
  ])('announces a new arrival soon after a knock with %i people', (participants, gap) => {
    const { heard, change } = meeting({ managing: true, participants })
    change({ waiting: ['ana'] })
    wait(4)
    change({ waiting: [] })
    away = true
    change({ waiting: ['ben'] })
    wait(gap - 5)
    expect(heard).toEqual(['lobby'])
    wait(1)
    expect(heard).toEqual(['lobby', 'lobby'])
  })

  it('reminds an away host at most once a minute in a busy meeting', () => {
    const { heard, change } = meeting({ managing: true, participants: 16 })
    away = true
    change({ waiting: ['ana'] })
    wait(59)
    expect(heard).toEqual(['lobby'])
    wait(1)
    expect(heard).toEqual(['lobby', 'lobby'])
  })

  it('does not knock again when only the new arrival gives up', () => {
    const { heard, change } = meeting({ managing: true })
    change({ waiting: ['ana'] })
    wait(4)
    change({ waiting: ['ana', 'ben'] })
    wait(2)
    change({ waiting: ['ana'] })
    wait(13)
    expect(heard).toEqual(['lobby'])
    away = true
    wait(1)
    expect(heard).toEqual(['lobby', 'lobby'])
  })

  it('holds a reminder back when the meeting becomes busy after the knock', () => {
    const { heard, change } = meeting({ managing: true, participants: 15 })
    away = true
    change({ waiting: ['ana'] })
    wait(5)
    change({ participants: 16 })
    wait(54)
    expect(heard).toEqual(['lobby'])
    wait(1)
    expect(heard).toEqual(['lobby', 'lobby'])
  })

  it.each([
    [[], ['lobby']],
    [['ana'], ['lobby', 'lobby']],
  ])('knocks after a reconnect only if someone still waits: %j', (waiting, expected) => {
    const { heard, change } = meeting({ managing: true })
    away = true
    change({ waiting: ['ana'] })
    change({ recovering: true })
    wait(60)
    expect(heard).toEqual(['lobby'])
    change({ recovering: false })
    wait(1)
    change({ waiting })
    wait(1)
    expect(heard).toEqual(expected)
  })

  it('rings when somebody else joins right after the last person left', () => {
    const { heard, change } = meeting()
    change({ participants: 1, company: [] })
    wait(5)
    change({ participants: 2, company: ['ben'] })
    expect(heard).toEqual(['join'])
  })

  it('rings for the same person when you leave and enter again', () => {
    const { heard, change } = meeting()
    change({ state: 'preview' })
    change({ state: 'joined', participants: 1, company: [] })
    wait(5)
    change({ participants: 2, company: ['ana'] })
    expect(heard).toEqual(['join'])
  })

  it('stays silent about people who appear once a lost connection is back', () => {
    const { heard, change } = meeting({ participants: 1, company: [] })
    change({ recovering: true })
    wait(20)
    change({ recovering: false, participants: 0 })
    change({ participants: 80, company: ['ana'] })
    expect(heard).toEqual([])
  })

  it('keeps chat silent until it knows how many people are in the meeting', () => {
    const { chimes, heard, change } = meeting({ participants: 0, company: [] })
    chimes.chatArrived()
    expect(heard).toEqual([])
    change({ participants: 3, company: ['ana'] })
    chimes.chatArrived()
    expect(heard).toEqual(['chat'])
  })

  it('chimes for a conversation whose first message came too soon', () => {
    const { chimes, heard, change } = meeting({ participants: 1, company: [] })
    change({ participants: 2, company: ['ana'] })
    wait(4)
    chimes.chatArrived()
    wait(10)
    chimes.chatArrived()
    wait(15)
    chimes.chatArrived()
    expect(heard).toEqual(['join', 'chat'])
  })

  it('stays silent about a recording and people that return with a lost connection', () => {
    const { heard, change } = meeting({ recording: true })
    change({ recovering: true, recording: false, company: [] })
    wait(20)
    change({ recovering: false, recording: true, participants: 0 })
    change({ participants: 3, company: ['ana'] })
    expect(heard).toEqual([])
  })

  it('plays each routine sound once while the tab is hidden', () => {
    const { chimes, heard } = meeting({ managing: true })
    hidden = true
    chimes.handRaised()
    wait(60)
    chimes.handRaised()
    expect(heard).toEqual(['hand'])
    hidden = false
    document.dispatchEvent(new Event('visibilitychange'))
    hidden = true
    chimes.handRaised()
    expect(heard).toEqual(['hand', 'hand'])
  })

  it('lets a sound that is turned off neither play nor hold back the next one', () => {
    const { chimes, heard } = meeting({ managing: true }, ['chat'])
    chimes.chatArrived()
    chimes.handRaised()
    expect(heard).toEqual(['hand'])
  })
})
