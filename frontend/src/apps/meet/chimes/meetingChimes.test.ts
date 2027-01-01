import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { createMeetingChimes, type Chime, type MeetingSituation } from './meetingChimes'

const SECOND = 1000
let hidden = true

beforeEach(() => {
  hidden = true
  vi.useFakeTimers()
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
  it('plays only the lobby knock and being let in while you are on the Meet tab', () => {
    hidden = false
    const { chimes, heard, change } = meeting({
      state: 'waiting',
      managing: true,
      participants: 1,
      company: [],
    })
    change({ state: 'joined' })
    change({ participants: 2, company: ['ana'] })
    wait(20)
    chimes.chatArrived()
    wait(20)
    chimes.handRaised()
    change({ recording: true })
    change({ recording: false })
    change({ waiting: ['ben'] })
    expect(heard).toEqual(['admitted', 'lobby'])
  })

  it('chimes for the next message once you leave the Meet tab', () => {
    const { chimes, heard } = meeting()
    hidden = false
    chimes.chatArrived()
    hidden = true
    wait(1)
    chimes.chatArrived()
    expect(heard).toEqual(['chat'])
  })

  it('chimes once per chat conversation', () => {
    const { chimes, heard } = meeting()
    for (let message = 0; message < 6; message++) {
      chimes.chatArrived()
      wait(40)
    }
    expect(heard).toEqual(['chat'])
    wait(20)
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

  it('knocks once for hosts, and never for people who cannot admit anyone', () => {
    const host = meeting({ managing: true })
    host.change({ waiting: ['ana'] })
    wait(300)
    expect(host.heard).toEqual(['lobby'])
    const guest = meeting()
    guest.change({ waiting: ['ana'] })
    expect(guest.heard).toEqual([])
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

  it('rings when someone joins you while you are alone, not for later people', () => {
    const { heard, change } = meeting({ participants: 0, company: [] })
    change({ participants: 1 })
    wait(1)
    change({ participants: 2, company: ['ana'] })
    expect(heard).toEqual(['join'])
    wait(60)
    change({ participants: 3, company: ['ana', 'ben'] })
    expect(heard).toEqual(['join'])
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

  it.each([
    [3, 10],
    [16, 60],
  ])('announces a new arrival soon after a knock with %i people', (participants, gap) => {
    const { heard, change } = meeting({ managing: true, participants })
    change({ waiting: ['ana'] })
    wait(4)
    change({ waiting: [] })
    change({ waiting: ['ben'] })
    wait(gap - 5)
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
    wait(60)
    expect(heard).toEqual(['lobby'])
  })

  it.each([
    [['ana'], ['lobby']],
    [
      ['ana', 'ben'],
      ['lobby', 'lobby'],
    ],
  ])('knocks after a reconnect only if the new arrival still waits: %j', (waiting, expected) => {
    const { heard, change } = meeting({ managing: true })
    change({ waiting: ['ana'] })
    wait(4)
    change({ waiting: ['ana', 'ben'] })
    change({ recovering: true })
    wait(60)
    expect(heard).toEqual(['lobby'])
    change({ recovering: false })
    wait(1)
    change({ waiting })
    wait(1)
    expect(heard).toEqual(expected)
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
    const { heard, change } = meeting({ participants: 1, company: [], recording: true })
    change({ recovering: true, recording: false })
    wait(20)
    change({ recovering: false, recording: true, participants: 0 })
    change({ participants: 3, company: ['ana'] })
    expect(heard).toEqual([])
  })

  it('lets a sound that is turned off neither play nor hold back the next one', () => {
    const { chimes, heard } = meeting({ managing: true }, ['chat'])
    chimes.chatArrived()
    chimes.handRaised()
    expect(heard).toEqual(['hand'])
  })
})
