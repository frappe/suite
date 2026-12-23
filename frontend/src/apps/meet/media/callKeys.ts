import type { api, InputOf, OutputOf } from '@/api'

import { ed25519KeyPair, exportEd25519PublicKey } from '../utils/media/e2ee'
import { bufferToBase64, bytesFromBase64 } from '../utils/media/e2eePrimitives'
import {
  TsMlsEpochProtocolProvider,
  type EpochKeyPackage,
  type EpochMember,
  type EpochMemberInput,
} from '../utils/media/EpochProtocolProvider'

type KeyApi = typeof api.meet.keys
type KeyInput<Action extends keyof KeyApi> = Omit<
  InputOf<KeyApi[Action]>,
  'meeting_id' | 'call_id' | 'connection_id' | 'guest_id' | 'guest_session_token'
>
type Changes = OutputOf<KeyApi['changes']>
type EpochState = Awaited<ReturnType<TsMlsEpochProtocolProvider['processCommit']>>

export interface CallKeyServer {
  offer(input: KeyInput<'offer'>): Promise<{ accepted: boolean }>
  commit(input: KeyInput<'commit'>): Promise<{ accepted: boolean }>
  changes(input: KeyInput<'changes'>): Promise<Changes>
}

export interface CallKey {
  version: number
  secret: Uint8Array<ArrayBuffer>
  senderId: number
  signingKey: CryptoKey
  members: EpochMember[]
  latest: boolean
}

type Offer = EpochMember & {
  keyPackage: EpochKeyPackage['publicPackage']
  keyed: boolean
}

interface Identity {
  input: EpochMemberInput
  signingKey: CryptoKey
  keyPackage: EpochKeyPackage
  leafKey: string
}

const RETRY_MS = 500
const COMMIT_TURN_MS = 2000
const START_OVER_MS = 15_000
const MAX_JOINS_PER_COMMIT = 30

export function createCallKeys(options: {
  meetingId: string
  participantId: () => string
  server: CallKeyServer
  present: () => ReadonlySet<string> | undefined
  onKey: (key: CallKey) => Promise<void> | void
  onLost: () => void
}) {
  const { server, participantId } = options
  const mls = new TsMlsEpochProtocolProvider()
  const seenKeys = new Set<string>()
  let identity: Identity | undefined
  let epoch: EpochState | undefined
  let version = 0
  let revision = -1
  let offered: number | undefined
  let ownCommit: { commit: string; epoch: EpochState } | undefined
  let waitingSince: number | undefined
  let unsettled = false
  let running: Promise<void> | undefined
  let requested = false
  let closed = false
  let retry: ReturnType<typeof setTimeout> | undefined

  async function createIdentity(): Promise<Identity> {
    const pair = await ed25519KeyPair()
    const senderId = crypto.getRandomValues(new Uint32Array(1))[0] || 1
    const input = {
      groupId: options.meetingId,
      userId: participantId(),
      deviceId: String(senderId),
      senderId,
      signingPubKey: await exportEd25519PublicKey(pair.publicKey),
    }
    const keyPackage = await mls.generateKeyPackage(input)
    const { leafKey } = mls.memberOf(keyPackage.publicPackage)
    return { input, signingKey: pair.privateKey, keyPackage, leafKey }
  }

  function startOver() {
    if (epoch) {
      waitingSince = undefined
      if (!closed) options.onLost()
    }
    identity = undefined
    epoch = undefined
    ownCommit = undefined
  }

  function offersOf(members: Changes['members']): Offer[] {
    return members.flatMap(({ key_package, participant, sender_id, keyed }) => {
      try {
        const keyPackage = mls.decodeKeyPackage(bytesFromBase64(key_package))
        const claimed = mls.memberOf(keyPackage)
        const usable = keyPackage.leafNode.capabilities.credentials.includes('basic')
        if (usable && claimed.userId === participant && claimed.senderId === sender_id)
          return [{ ...claimed, keyPackage, keyed }]
      } catch {}
      return []
    })
  }

  const offeredBy = (offers: Offer[]) => (member: EpochMember) =>
    offers.some(
      ({ userId, senderId, signingPubKey, leafKey }) =>
        userId === member.userId &&
        senderId === member.senderId &&
        signingPubKey === member.signingPubKey &&
        leafKey === member.leafKey,
    )

  async function adopt(next: EpochState, by: Identity, offers: Offer[], latest = true) {
    const members = mls.members(next.state)
    if (!members.some((member) => member.leafKey === by.leafKey)) return startOver()
    epoch = next
    for (const key of mls.keysIn(next.state)) seenKeys.add(key)
    ownCommit = undefined
    waitingSince = undefined
    await options.onKey({
      version,
      secret: next.meetingSecret,
      senderId: by.input.senderId,
      signingKey: by.signingKey,
      members: members.filter(offeredBy(offers)),
      latest,
    })
  }

  async function follow(
    entry: Changes['epochs'][number],
    by: Identity,
    offers: Offer[],
    latest: boolean,
  ) {
    const previous = version
    version = entry.epoch
    if (epoch) {
      if (entry.commit === null || entry.epoch !== previous + 1) return startOver()
      const next =
        ownCommit?.commit === entry.commit
          ? ownCommit.epoch
          : await mls.processCommit(epoch.state, mls.decodeCommit(bytesFromBase64(entry.commit)))
      await adopt(next, by, offers, latest)
    } else if (entry.welcome) {
      const { publicPackage, privatePackage } = by.keyPackage
      const welcome = mls.decodeWelcome(bytesFromBase64(entry.welcome))
      const joined = await mls.joinFromWelcome(welcome, publicPackage, privatePackage)
      await adopt(joined, by, offers, latest)
    }
  }

  async function begin(by: Identity, head: number, offers: Offer[]) {
    const genesis = await mls.createGenesisEpoch(by.input, by.keyPackage)
    const { accepted } = await server.commit({ epoch: head + 1, joined: [] })
    if (!accepted || closed) return
    version = head + 1
    await adopt(genesis, by, offers)
  }

  async function validOffers(offers: Offer[], by: Identity) {
    if (!offers.length) return []
    const used = new Set(seenKeys)
    const trial = await mls.createGenesisEpoch(by.input)
    const valid: Offer[] = []
    for (const offer of offers) {
      const keys = mls.keysOf(offer.keyPackage)
      if (keys.some((key) => used.has(key))) continue
      try {
        const { epoch: joined } = await mls.replaceMembers(trial.state, [offer.keyPackage], [])
        await mls.replaceMembers(joined.state, [], [])
        valid.push(offer)
        for (const key of keys) used.add(key)
        if (valid.length === MAX_JOINS_PER_COMMIT) break
      } catch (error) {
        console.warn('Skipped an invalid key package:', error)
      }
    }
    return valid
  }

  async function changeMembers(
    current: EpochState,
    by: Identity,
    offers: Offer[],
    present: ReadonlySet<string>,
  ) {
    const live = offers.filter((offer) => present.has(offer.userId))
    const isLive = offeredBy(live)
    const leaves = mls.members(current.state)
    const staying = leaves.filter((leaf) => leaf.leafKey === by.leafKey || isLive(leaf))
    const leaving = leaves.filter((leaf) => !staying.includes(leaf)).map((leaf) => leaf.leafIndex)
    const waiting = live.filter((offer) => !offer.keyed)
    if (!leaving.length && !waiting.length) {
      waitingSince = undefined
      return
    }
    unsettled = true
    waitingSince ??= Date.now()
    const turn = staying.findIndex((leaf) => leaf.leafKey === by.leafKey)
    if (Date.now() - waitingSince < turn * COMMIT_TURN_MS) return

    const joining = leaving.length ? [] : await validOffers(waiting, by)
    if (closed) return
    if (!leaving.length && !joining.length) {
      unsettled = false
      waitingSince = undefined
      return
    }
    const packages = joining.map((member) => member.keyPackage)
    const made = await mls.replaceMembers(current.state, packages, leaving).catch(startOver)
    if (!made || closed) return
    const commit = bufferToBase64(mls.encodeCommit(made.commit))
    ownCommit = { commit, epoch: made.epoch }
    const { accepted } = await server.commit({
      epoch: version + 1,
      commit,
      welcome: made.welcome && bufferToBase64(mls.encodeWelcome(made.welcome)),
      joined: joining.map((member) => member.senderId),
    })
    if (accepted) requested = true
  }

  async function step() {
    unsettled = true
    const by = (identity ??= await createIdentity())
    const changes = await server.changes({ after: version })
    if (closed) return
    revision = changes.revision
    const offers = offersOf(changes.members)
    for (const entry of changes.epochs) {
      try {
        await follow(entry, by, offers, entry.epoch === changes.epoch)
      } catch (error) {
        console.warn('Could not follow an encryption key change:', error)
        startOver()
      }
      if (closed) return
      if (!identity) break
    }
    if (epoch && version !== changes.epoch) startOver()
    version = changes.epoch
    if (changes.epochs.some((entry) => entry.commit === null)) waitingSince = undefined
    const own = changes.members.find((member) => member.participant === participantId())
    if (own?.sender_id === by.input.senderId && own.keyed !== Boolean(epoch)) startOver()
    if (!identity) {
      requested = true
      return
    }
    if (own?.sender_id !== by.input.senderId) {
      const { accepted } = await server.offer({
        sender_id: by.input.senderId,
        key_package: bufferToBase64(mls.encodeKeyPackage(by.keyPackage.publicPackage)),
      })
      if (!accepted) startOver()
      else if (offered !== by.input.senderId) requested = true
      offered = by.input.senderId
      return
    }
    const present = options.present()
    if (!present) return
    if (epoch) {
      unsettled = false
      await changeMembers(epoch, by, offers, present)
      return
    }
    waitingSince ??= Date.now() + Math.random() * COMMIT_TURN_MS
    const someoneCanAddUs = changes.members.some(
      (member) => member.keyed && present.has(member.participant),
    )
    if (!someoneCanAddUs || Date.now() - waitingSince > START_OVER_MS) {
      await begin(by, changes.epoch, offers)
      requested = true
    }
  }

  async function run() {
    clearTimeout(retry)
    try {
      while (requested && !closed) {
        requested = false
        await step()
      }
    } catch (error) {
      unsettled = true
      console.warn('Could not update the encryption key:', error)
    } finally {
      running = undefined
      if (!closed && unsettled) retry = setTimeout(() => void update(), RETRY_MS)
    }
  }

  function update(): Promise<void> {
    if (closed) return Promise.resolve()
    requested = true
    return (running ??= run())
  }

  return {
    update,
    head: () => version,
    observe(next: number | undefined) {
      if (next !== undefined && next !== revision) void update()
    },
    close() {
      closed = true
      clearTimeout(retry)
    },
  }
}
