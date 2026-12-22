import { afterEach, expect, it, vi } from 'vitest'

import { bufferToBase64 } from '../utils/media/e2eePrimitives'
import { TsMlsEpochProtocolProvider } from '../utils/media/EpochProtocolProvider'
import { createCallKeys, type CallKey, type CallKeyServer } from './callKeys'

type Changes = Awaited<ReturnType<CallKeyServer['changes']>>
type Epoch = { commit: string | null; welcome?: string; joined: number[]; group: number[] }

const open: { close(): void }[] = []
afterEach(() => {
  for (const keys of open.splice(0)) keys.close()
  vi.useRealTimers()
})

function call() {
  const present = new Set<string>()
  const offers = new Map<string, { sender_id: number; key_package: string }>()
  const epochs: Epoch[] = []
  const listeners = new Map<string, () => Promise<void>>()
  let revision = 0

  function changed() {
    revision += 1
    for (const update of listeners.values()) void update()
  }

  function server(participant: string): CallKeyServer {
    const members = (): Changes['members'] =>
      [...offers].map(([name, offer]) => ({
        participant: name,
        ...offer,
        keyed: epochs.at(-1)?.group.includes(offer.sender_id) ?? false,
      }))
    return {
      async offer(input) {
        offers.set(participant, input)
        changed()
        return { accepted: true }
      },
      async commit({ epoch, commit = null, welcome, joined }) {
        const own = members().find((member) => member.participant === participant)
        if (epoch !== epochs.length + 1 || !own || (commit !== null && !own.keyed))
          return { accepted: false }
        const group = members()
          .filter((member) => member.keyed || joined.includes(member.sender_id))
          .map((member) => member.sender_id)
        epochs.push({ commit, welcome, joined, group: commit === null ? [own.sender_id] : group })
        changed()
        return { accepted: true }
      },
      async changes({ after }) {
        const own = offers.get(participant)?.sender_id
        return {
          revision,
          epoch: epochs.length,
          members: members(),
          epochs: epochs.slice(after).map(({ commit, welcome, joined }, index) => ({
            epoch: after + index + 1,
            commit,
            joined,
            welcome: own !== undefined && joined.includes(own) ? welcome : undefined,
          })),
        }
      },
    }
  }

  function join(name: string, overrides: Partial<CallKeyServer> = {}) {
    const adopted: CallKey[] = []
    const keys = createCallKeys({
      meetingId: 'room',
      participantId: () => name,
      server: { ...server(name), ...overrides },
      present: () => present,
      onKey: (key) => void adopted.push(key),
    })
    open.push(keys)
    present.add(name)
    listeners.set(name, keys.update)
    changed()
    return { adopted, keys }
  }

  function leave(name: string) {
    present.delete(name)
    offers.delete(name)
    listeners.delete(name)
    changed()
  }

  return { join, leave, server, present }
}

const text = (key: CallKey | undefined) => key && `${key.version}:${key.secret.join()}`

async function agreed(
  people: { adopted: CallKey[] }[],
  names: string[],
  timeout = 5000,
): Promise<CallKey> {
  await vi.waitFor(
    () => {
      const [first, ...others] = people.map((person) => person.adopted.at(-1))
      expect(first?.members.map((member) => member.userId).sort()).toEqual(names)
      for (const other of others) expect(text(other)).toBe(text(first))
    },
    { timeout },
  )
  return people[0].adopted.at(-1)!
}

it('gives everyone who joins at once one key and replaces it when someone leaves', async () => {
  const { join, leave } = call()
  const ann = join('ann')
  const ben = join('ben')
  const cal = join('cal')
  const shared = await agreed([ann, ben, cal], ['ann', 'ben', 'cal'])

  leave('ann')
  const after = await agreed([ben, cal], ['ben', 'cal'])
  expect(after.version).toBeGreaterThan(shared.version)
  expect(text(ann.adopted.at(-1))).toBe(text(shared))

  const dee = join('dee')
  await agreed([ben, cal, dee], ['ben', 'cal', 'dee'])
  expect(dee.adopted.map(text)).not.toContain(text(after))
})

it('keeps going when a commit was stored but its reply was lost', async () => {
  const { join, server } = call()
  const real = server('ann')
  let lost = 0
  const ann = join('ann', {
    async commit(input) {
      const result = await real.commit(input)
      if (input.joined.length && input.epoch > 2 && lost++ === 0) throw new Error('network')
      return result
    },
  })
  await agreed([ann], ['ann'])
  const ben = join('ben')
  await agreed([ann, ben], ['ann', 'ben'])
  const cal = join('cal')
  const key = await agreed([ann, ben, cal], ['ann', 'ben', 'cal'])
  expect(lost).toBe(1)
  expect(key.version).toBe(3)
})

it('starts over when nobody left in the call holds the key', async () => {
  const { join, leave } = call()
  const ann = join('ann')
  const first = await agreed([ann], ['ann'])
  leave('ann')
  const ben = join('ben')
  const cal = join('cal')
  const next = await agreed([ben, cal], ['ben', 'cal'])
  expect(next.version).toBeGreaterThan(first.version)
})

it('leaves out a key package that claims to be someone else', async () => {
  const { join, server, present } = call()
  const ann = join('ann')
  await agreed([ann], ['ann'])
  const mls = new TsMlsEpochProtocolProvider()
  const forged = await mls.generateKeyPackage({
    groupId: 'room',
    userId: 'ben',
    deviceId: '5',
    senderId: 5,
    signingPubKey: 'forged',
  })
  present.add('eve')
  await server('eve').offer({
    sender_id: 5,
    key_package: bufferToBase64(mls.encodeKeyPackage(forged.publicPackage)),
  })
  const ben = join('ben')
  await agreed([ann, ben], ['ann', 'ben'])
  const everAdded = ann.adopted.flatMap((key) => key.members.map((member) => member.senderId))
  expect(everAdded).not.toContain(5)
})
