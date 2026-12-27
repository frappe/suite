import { describe, expect, it } from 'vitest'

import { TsMlsEpochProtocolProvider } from '../EpochProtocolProvider'

describe('TsMlsEpochProtocolProvider', () => {
  const input = (senderId: number) => ({
    groupId: 'meeting-vscl-sabe-ykvp',
    userId: `user-${senderId}`,
    deviceId: 'laptop',
    senderId,
    signingPubKey: 'MCowBQYDK2VwAyEAh+OJTqK5xh0L0d3CjGqC7qh0IqR2rQXv5hOv7yvVNnQ=',
  })

  it.each([1, 2])(
    'keeps the new secret from everyone when %i members are removed',
    async (count) => {
      const provider = new TsMlsEpochProtocolProvider()
      const alice = await provider.createGenesisEpoch(input(1))
      const packages = await Promise.all(
        [2, 3, 4].map((id) => provider.generateKeyPackage(input(id))),
      )
      const added = await provider.replaceMembers(
        alice.state,
        packages.map((item) => item.publicPackage),
        [],
      )
      const [bob, , dave] = await Promise.all(
        packages.map((item) =>
          provider.joinFromWelcome(added.welcome!, item.publicPackage, item.privatePackage),
        ),
      )
      const removed = await provider.replaceMembers(added.epoch.state, [], [1, 2].slice(0, count))
      const secretFor = async (state: typeof bob.state) =>
        (await provider.processCommit(state, removed.commit)).meetingSecret
      expect(await secretFor(dave.state)).toEqual(removed.epoch.meetingSecret)
      expect(await secretFor(bob.state).catch(() => undefined)).not.toEqual(
        removed.epoch.meetingSecret,
      )
    },
  )

  it('lets people who join one after another in after someone has left', async () => {
    const provider = new TsMlsEpochProtocolProvider()
    let { state } = await provider.createGenesisEpoch(input(1))
    const add = async (senderId: number) => {
      const { publicPackage, privatePackage } = await provider.generateKeyPackage(input(senderId))
      const added = await provider.replaceMembers(state, [publicPackage], [])
      state = added.epoch.state
      const welcome = provider.decodeWelcome(provider.encodeWelcome(added.welcome!))
      const joined = await provider.joinFromWelcome(welcome, publicPackage, privatePackage)
      expect(joined.meetingSecret).toEqual(added.epoch.meetingSecret)
    }
    for (const senderId of [2, 3, 4, 5]) await add(senderId)
    state = (await provider.replaceMembers(state, [], [2])).epoch.state

    await add(6)
    await add(7)
  })
})
