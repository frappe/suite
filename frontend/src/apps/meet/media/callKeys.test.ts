import { encode, getCiphersuiteImpl, keyPackageEncoder } from 'ts-mls'
import { afterEach, expect, it, vi } from 'vitest'

import { bufferToBase64, bytesFromBase64 } from '../utils/media/e2eePrimitives'
import {
  TsMlsEpochProtocolProvider,
  type EpochKeyPackage,
} from '../utils/media/EpochProtocolProvider'
import { createCallEncryption } from './callEncryption'
import { createCallKeys, type CallKey, type CallKeyServer } from './callKeys'

type Changes = Awaited<ReturnType<CallKeyServer['changes']>>
type Epoch = {
  commit: string | null
  welcome?: string
  joined: number[]
  group: Map<string, number>
}

vi.setConfig({ testTimeout: 60_000 })
const waitFor = (check: () => unknown) => vi.waitFor(check, { timeout: 10_000 })

const open: { close(): void }[] = []
afterEach(() => {
  for (const keys of open.splice(0)) keys.close()
  vi.useRealTimers()
  vi.restoreAllMocks()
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
        keyed: epochs.at(-1)?.group.get(name) === offer.sender_id,
      }))
    return {
      async offer(input) {
        offers.set(participant, input)
        changed()
        return { accepted: true }
      },
      async commit({ epoch, commit = null, welcome, joined }) {
        const listed = members()
        const own = listed.find((member) => member.participant === participant)
        if (epoch !== epochs.length + 1 || !own || (commit !== null && !own.keyed))
          return { accepted: false }
        const group = listed.filter((member) =>
          commit === null ? member === own : member.keyed || joined.includes(member.sender_id),
        )
        epochs.push({
          commit,
          welcome,
          joined,
          group: new Map(group.map((member) => [member.participant, member.sender_id])),
        })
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
  timeout = 10_000,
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

async function changeLeaf(
  { publicPackage, privatePackage }: EpochKeyPackage,
  changes: Partial<EpochKeyPackage['publicPackage']['leafNode']>,
) {
  const { signature } = await getCiphersuiteImpl('MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519')
  const sign = (label: string, content: Uint8Array) => {
    const name = new TextEncoder().encode(`MLS 1.0 ${label}`)
    const length = [0x40 | (content.length >> 8), content.length & 0xff]
    return signature.sign(
      privatePackage.signaturePrivateKey,
      Uint8Array.of(name.length, ...name, ...length, ...content),
    )
  }
  const empty = new Uint8Array()
  const unsigned = { ...publicPackage.leafNode, ...changes, signature: empty }
  const encoded = encode(keyPackageEncoder, {
    ...publicPackage,
    leafNode: unsigned,
    signature: empty,
  })
  const leafNode = {
    ...unsigned,
    signature: await sign('LeafNodeTBS', encoded.slice(2 + 2 + 1 + 32, -3)),
  }
  const changed = encode(keyPackageEncoder, { ...publicPackage, leafNode, signature: empty })
  return {
    ...publicPackage,
    leafNode,
    signature: await sign('KeyPackageTBS', changed.slice(0, -1)),
  }
}

function leafOf(keyPackage: string) {
  return new TsMlsEpochProtocolProvider().decodeKeyPackage(bytesFromBase64(keyPackage)).leafNode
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
      if (offered) await waitFor(() => expect(ann.adopted.at(-1)?.version).toBe(3))
      return real.changes(input)
    },
  })
  await waitFor(() => expect(ann.adopted.at(-1)?.version).toBe(2))
  const cal = join('cal')
  const key = await agreed([ann, ben, cal], ['ann', 'ben', 'cal'])
  expect(key.version).toBe(3)
  expect(ben.onLost).not.toHaveBeenCalled()
  expect(ben.adopted.map(({ version, latest }) => [version, latest])).toEqual([
    [2, false],
    [3, true],
  ])
})

it('gives up its key when others remove it, then gets a new one', async () => {
  const { join, present, changed } = call()
  const ann = join('ann')
  const ben = join('ben')
  await agreed([ann, ben], ['ann', 'ben'])
  const before = ben.onLost.mock.calls.length
  present.delete('ben')
  changed()
  await waitFor(() => expect(ben.onLost).toHaveBeenCalledTimes(before + 1))
  present.add('ben')
  changed()
  await agreed([ann, ben], ['ann', 'ben'])
})

it('neither trusts nor keeps a copy of someone that another member added', async () => {
  const { join, server, present } = call()
  const ann = join('ann')
  await agreed([ann], ['ann'])
  const mls = new TsMlsEpochProtocolProvider()
  const packageFor = (member: { userId: string; senderId: number; signingPubKey: string }) =>
    mls.generateKeyPackage({ groupId: 'room', deviceId: 'device', ...member })
  const eve = await packageFor({ userId: 'eve', senderId: 5, signingPubKey: 'eve' })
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
  const [real] = ann.adopted.at(-1)!.members
  const copy = await packageFor(real)
  const { commit, epoch } = await mls.replaceMembers(joined.state, [copy.publicPackage], [])
  expect(mls.members(epoch.state)).toHaveLength(3)
  const stored = await eveServer.commit({
    epoch: added.epoch + 1,
    commit: bufferToBase64(mls.encodeCommit(commit)),
    joined: [],
  })
  expect(stored.accepted).toBe(true)
  await waitFor(() => expect(ann.adopted.at(-1)?.version).toBe(added.epoch + 2))
  const [removal] = (await eveServer.changes({ after: added.epoch + 1 })).epochs
  const after = await mls.processCommit(
    epoch.state,
    mls.decodeCommit(bytesFromBase64(removal.commit!)),
  )
  expect(mls.members(after.state).map((member) => member.userId)).toEqual(['ann', 'eve'])
  expect(ann.adopted.at(-2)?.members.map((member) => member.leafKey)).not.toContain(
    mls.memberOf(copy.publicPackage).leafKey,
  )
})

it('still adds and removes people when others offer broken or copied keys', async () => {
  const { join, leave, server, present } = call()
  const ann = join('ann')
  const ben = join('ben')
  await agreed([ann, ben], ['ann', 'ben'])
  const mls = new TsMlsEpochProtocolProvider()
  const packageFor = (userId: string, senderId: number) =>
    mls.generateKeyPackage({
      groupId: 'room',
      userId,
      deviceId: 'device',
      senderId,
      signingPubKey: userId,
    })
  const { state } = await mls.createGenesisEpoch({
    groupId: 'room',
    userId: 'zoe',
    deviceId: 'device',
    senderId: 4,
    signingPubKey: 'zoe',
  })
  const resigned = await changeLeaf(await packageFor('eve', 5), {})
  await expect(mls.replaceMembers(state, [resigned], [])).resolves.toBeDefined()
  const broken = (await packageFor('eve', 5)).publicPackage
  broken.signature[0] ^= 1
  const { members } = await server('ann').changes({ after: 0 })
  const [annKey, benKey] = members.map((member) => leafOf(member.key_package).hpkePublicKey)
  const copied = await changeLeaf(await packageFor('fay', 6), { hpkePublicKey: annKey })
  const zero = await changeLeaf(await packageFor('gus', 7), { hpkePublicKey: new Uint8Array(32) })
  const hal = await packageFor('hal', 8)
  const { capabilities } = hal.publicPackage.leafNode
  const unable = await changeLeaf(hal, { capabilities: { ...capabilities, credentials: [] } })
  for (const [name, sender_id, keyPackage] of [
    ['eve', 5, broken],
    ['fay', 6, copied],
    ['gus', 7, zero],
    ['hal', 8, unable],
  ] as const) {
    present.add(name)
    await server(name).offer({
      sender_id,
      key_package: bufferToBase64(mls.encodeKeyPackage(keyPackage)),
    })
  }
  const cal = join('cal')
  await agreed([ann, ben, cal], ['ann', 'ben', 'cal'])
  leave('ben')
  await agreed([ann, cal], ['ann', 'cal'])
  const reused = await changeLeaf(await packageFor('ivy', 9), { hpkePublicKey: benKey })
  present.add('ivy')
  await server('ivy').offer({
    sender_id: 9,
    key_package: bufferToBase64(mls.encodeKeyPackage(reused)),
  })
  const dan = join('dan')
  await agreed([ann, cal, dan], ['ann', 'cal', 'dan'])
})

it('starts over when a member leaves behind a change nobody can follow', async () => {
  const { join, server, present, changed } = call()
  const ann = join('ann')
  await agreed([ann], ['ann'])
  const mls = new TsMlsEpochProtocolProvider()
  const eve = await mls.generateKeyPackage({
    groupId: 'room',
    userId: 'eve',
    deviceId: 'device',
    senderId: 5,
    signingPubKey: 'eve',
  })
  const eveServer = server('eve')
  present.add('eve')
  await eveServer.offer({
    sender_id: 5,
    key_package: bufferToBase64(mls.encodeKeyPackage(eve.publicPackage)),
  })
  await agreed([ann], ['ann', 'eve'])
  const [added] = (await eveServer.changes({ after: 0 })).epochs
  const joined = await mls.joinFromWelcome(
    mls.decodeWelcome(bytesFromBase64(added.welcome!)),
    eve.publicPackage,
    eve.privatePackage,
  )
  const { commit } = await mls.replaceMembers(joined.state, [], [])
  const broken = mls.encodeCommit(commit)
  broken[broken.length - 1] ^= 1
  present.delete('eve')
  const stored = await eveServer.commit({
    epoch: added.epoch + 1,
    commit: bufferToBase64(broken),
    joined: [],
  })
  expect(stored.accepted).toBe(true)
  changed()
  await waitFor(() => expect(ann.onLost).toHaveBeenCalledOnce())
  const ben = join('ben')
  await agreed([ann, ben], ['ann', 'ben'])
})

it('settles after many people join and leave', async () => {
  const { join, leave } = call()
  const people = new Map<string, ReturnType<typeof join>>()
  for (let index = 0; index < 6; index++) people.set(`p${index}`, join(`p${index}`))
  const settled = () => agreed([...people.values()], [...people.keys()].sort(), 20_000)
  await settled()
  for (const [index, gone] of ['p2', 'p0', 'p4'].entries()) {
    leave(gone)
    people.delete(gone)
    await settled()
    for (const name of [`q${index}`, `r${index}`]) {
      people.set(name, join(name))
      await settled()
    }
  }
})

it('starts over when it cannot change the group, unless the call has closed', async () => {
  const { join, leave } = call()
  const ann = join('ann')
  await agreed([ann], ['ann'])
  const ben = join('ben')
  join('cal')
  await agreed([ann, ben], ['ann', 'ben', 'cal'])
  const replace = vi.spyOn(TsMlsEpochProtocolProvider.prototype, 'replaceMembers')
  replace.mockRejectedValueOnce(new Error('Broken group'))
  leave('cal')
  await waitFor(() => expect(ann.onLost).toHaveBeenCalledOnce())
  await agreed([ann, ben], ['ann', 'ben'])

  const failing = Promise.withResolvers<never>()
  replace.mockClear()
  replace.mockReturnValueOnce(failing.promise)
  leave('ben')
  await waitFor(() => expect(replace).toHaveBeenCalled())
  ann.keys.close()
  failing.reject(new Error('Broken group'))
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(ann.onLost).toHaveBeenCalledOnce()
})

it('seals nothing until it has caught up with the newest key', async () => {
  const { join, server, present, changed } = call()
  const ann = join('ann')
  await agreed([ann], ['ann'])
  const real = server('ben')
  present.add('ben')
  const update = Promise.withResolvers<void>()
  const process = TsMlsEpochProtocolProvider.prototype.processCommit
  const ben = createCallEncryption({
    meetingId: 'room',
    participantId: () => 'ben',
    snapshot: () => ({
      state: 'joined',
      participants: ['ann', 'ben', 'cal'].map((subject) => ({ connection: subject, subject })),
      publications: [],
      remoteTracks: [],
      localTracks: {},
      visibleCameraLimit: 16,
    }),
    server: {
      ...real,
      async offer(input) {
        const result = await real.offer(input)
        await waitFor(() => expect(ann.adopted.at(-1)?.version).toBe(2))
        join('cal')
        await waitFor(() => expect(ann.adopted.at(-1)?.version).toBe(3))
        vi.spyOn(TsMlsEpochProtocolProvider.prototype, 'processCommit').mockImplementationOnce(
          async function (this: TsMlsEpochProtocolProvider, ...args) {
            await update.promise
            return process.apply(this, args)
          },
        )
        return result
      },
    },
  })
  open.push(ben)
  changed()
  void ben.start(5000)
  const sealed = vi.fn()
  await waitFor(() => expect(TsMlsEpochProtocolProvider.prototype.processCommit).toHaveBeenCalled())
  void ben.seal('Hello').then(sealed)
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(sealed).not.toHaveBeenCalled()
  update.resolve()
  await waitFor(() => expect(sealed).toHaveBeenCalledWith(expect.stringMatching(/^e2ee:3:/)))
})
