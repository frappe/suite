import { afterEach, expect, it, vi } from 'vitest'

import { bufferToBase64, bytesFromBase64 } from '../utils/media/e2eePrimitives'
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
        const welcomed = epochs.findIndex(({ joined }) => own !== undefined && joined.includes(own))
        const from = after || (welcomed < 0 ? epochs.length : welcomed)
        return {
          revision,
          epoch: epochs.length,
          members: members(),
          epochs: epochs.slice(from).map(({ commit, welcome, joined }, index) => ({
            epoch: from + index + 1,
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
    const onLost = vi.fn()
    const keys = createCallKeys({
      meetingId: 'room',
      participantId: () => name,
      server: { ...server(name), ...overrides },
      present: () => present,
      onKey: (key) => void adopted.push(key),
      onLost,
    })
    open.push(keys)
    present.add(name)
    listeners.set(name, keys.update)
    changed()
    return { adopted, keys, onLost }
  }

  function leave(name: string) {
    present.delete(name)
    offers.delete(name)
    listeners.delete(name)
    changed()
  }

  return { join, leave, server, present, changed }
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

it('follows keys that changed before a newcomer first asked', async () => {
  const { join, server } = call()
  const ann = join('ann')
  await agreed([ann], ['ann'])
  const real = server('ben')
  let offered = false
  const ben = join('ben', {
    async offer(input) {
      offered = true
      return real.offer(input)
    },
    async changes(input) {
      if (offered) await vi.waitFor(() => expect(ann.adopted.at(-1)?.version).toBe(3))
      return real.changes(input)
    },
  })
  await vi.waitFor(() => expect(ann.adopted.at(-1)?.version).toBe(2))
  const cal = join('cal')
  const key = await agreed([ann, ben, cal], ['ann', 'ben', 'cal'])
  expect(key.version).toBe(3)
  expect(ben.onLost).not.toHaveBeenCalled()
})

it('gives up its key when others remove it, then gets a new one', async () => {
  const { join, present, changed } = call()
  const ann = join('ann')
  const ben = join('ben')
  await agreed([ann, ben], ['ann', 'ben'])
  const before = ben.onLost.mock.calls.length
  present.delete('ben')
  changed()
  await vi.waitFor(() => expect(ben.onLost).toHaveBeenCalledTimes(before + 1))
  present.add('ben')
  changed()
  await agreed([ann, ben], ['ann', 'ben'])
})

it('does not trust a member someone added under another name', async () => {
  const { join, server, present } = call()
  const ann = join('ann')
  await agreed([ann], ['ann'])
  const mls = new TsMlsEpochProtocolProvider()
  const packageFor = (userId: string, senderId: number) =>
    mls.generateKeyPackage({
      groupId: 'room',
      userId,
      deviceId: String(senderId),
      senderId,
      signingPubKey: `${userId}-${senderId}`,
    })
  const eve = await packageFor('eve', 5)
  const eveServer = server('eve')
  present.add('eve')
  await eveServer.offer({
    sender_id: 5,
    key_package: bufferToBase64(mls.encodeKeyPackage(eve.publicPackage)),
  })
  await agreed([ann], ['ann', 'eve'])
  const [added] = (await eveServer.changes({ after: 0 })).epochs
  const welcome = mls.decodeWelcome(bytesFromBase64(added.welcome!))
  const joined = await mls.joinFromWelcome(welcome, eve.publicPackage, eve.privatePackage)
  const forged = await packageFor('ann', 6)
  const { commit } = await mls.replaceMembers(joined.state, [forged.publicPackage], [])
  const stored = await eveServer.commit({
    epoch: added.epoch + 1,
    commit: bufferToBase64(mls.encodeCommit(commit)),
    joined: [],
  })
  expect(stored.accepted).toBe(true)
  await vi.waitFor(() => expect(ann.adopted.at(-1)?.version).toBe(added.epoch + 2))
  const everTrusted = ann.adopted.flatMap((key) => key.members.map((member) => member.senderId))
  expect(everTrusted).not.toContain(6)
})
