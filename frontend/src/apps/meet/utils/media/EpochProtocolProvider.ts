import {
  createCommit,
  createGroup,
  defaultCapabilities,
  defaultLifetime,
  emptyPskIndex,
  generateKeyPackage,
  getCiphersuiteFromName,
  getCiphersuiteImpl,
  joinGroup,
  mlsExporter,
  processPublicMessage,
  zeroOutUint8Array,
  type ClientState,
  type Credential,
  type KeyPackage,
  type MLSMessage,
  type PrivateKeyPackage,
  type Proposal,
  type RatchetTree,
  type Welcome,
} from 'ts-mls'
import { decodeKeyPackage, encodeKeyPackage } from 'ts-mls/keyPackage.js'
import { decodeMlsMessage, encodeMlsMessage } from 'ts-mls/message.js'
import { decodeWelcome, encodeWelcome } from 'ts-mls/welcome.js'

import { isUnknownRecord } from '../../types'
import { bufferToBase64 } from './e2eePrimitives'

const MEET_MLS_CIPHERSUITE = 'MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519'
const MEET_MLS_MEETING_SECRET_LABEL = 'meet-e2ee|meeting-secret|v1'

export type EpochMemberInput = {
  groupId: string
  userId: string
  deviceId: string
  senderId: number
  signingPubKey: string
}

export type EpochMember = Pick<EpochMemberInput, 'userId' | 'senderId' | 'signingPubKey'> & {
  leafKey: string
}

type LeafIdentity = Pick<KeyPackage['leafNode'], 'credential' | 'signaturePublicKey'>

function readMember({ credential, signaturePublicKey }: LeafIdentity): EpochMember {
  if (credential.credentialType !== 'basic') throw new Error('Invalid MLS credential')
  const identity: unknown = JSON.parse(new TextDecoder().decode(credential.identity))
  if (
    !isUnknownRecord(identity) ||
    typeof identity.userId !== 'string' ||
    typeof identity.senderId !== 'number' ||
    typeof identity.signingPubKey !== 'string'
  )
    throw new Error('Invalid MLS credential')
  const { userId, senderId, signingPubKey } = identity
  return { userId, senderId, signingPubKey, leafKey: bufferToBase64(signaturePublicKey) }
}

type EpochStateResult = {
  epochNumber: number
  state: ClientState
  meetingSecret: Uint8Array<ArrayBuffer>
}

export type EpochKeyPackage = {
  publicPackage: KeyPackage
  privatePackage: PrivateKeyPackage
}

type AddMultipleMembersResult = {
  commit: MLSMessage
  welcome: Welcome
  epoch: EpochStateResult
}

type RemoveMemberResult = {
  commit: MLSMessage
  epoch: EpochStateResult
}

export interface EpochProtocolProvider {
  createGenesisEpoch(input: EpochMemberInput): Promise<EpochStateResult>
  generateKeyPackage(input: EpochMemberInput): Promise<EpochKeyPackage>
  encodeKeyPackage(keyPackage: KeyPackage): Uint8Array
  decodeKeyPackage(encoded: Uint8Array): KeyPackage
  encodeCommit(commit: MLSMessage): Uint8Array
  encodeWelcome(welcome: Welcome): Uint8Array
  decodeWelcome(encoded: Uint8Array): Welcome
  addMultipleMembers(
    state: ClientState,
    joiningMembers: KeyPackage[],
  ): Promise<AddMultipleMembersResult>
  removeMember(state: ClientState, removedLeafIndex: number): Promise<RemoveMemberResult>
  joinFromWelcome(
    welcome: Welcome,
    keyPackage: KeyPackage,
    privateKeyPackage: PrivateKeyPackage,
    ratchetTree?: RatchetTree,
  ): Promise<EpochStateResult>
  processCommit(state: ClientState, commit: MLSMessage): Promise<EpochStateResult>
  exportMeetingSecret(state: ClientState): Promise<Uint8Array<ArrayBuffer>>
}

export class TsMlsEpochProtocolProvider implements EpochProtocolProvider {
  async createGenesisEpoch(
    input: EpochMemberInput,
    offered?: EpochKeyPackage,
  ): Promise<EpochStateResult> {
    const cipherSuite = await this.getCipherSuite()
    const keyPackage = offered ?? (await this.generateKeyPackage(input))
    const state = await createGroup(
      new TextEncoder().encode(input.groupId),
      keyPackage.publicPackage,
      keyPackage.privatePackage,
      [],
      cipherSuite,
    )
    return this.buildStateResult(state)
  }

  async generateKeyPackage(input: EpochMemberInput): Promise<EpochKeyPackage> {
    const cipherSuite = await this.getCipherSuite()
    return generateKeyPackage(
      this.buildCredential(input),
      defaultCapabilities(),
      defaultLifetime,
      [],
      cipherSuite,
    )
  }

  encodeKeyPackage(keyPackage: KeyPackage): Uint8Array {
    return encodeKeyPackage(keyPackage)
  }

  decodeKeyPackage(encoded: Uint8Array): KeyPackage {
    const decoded = decodeKeyPackage(encoded, 0)
    if (!decoded) {
      throw new Error('Invalid MLS key package')
    }
    return decoded[0]
  }

  encodeCommit(commit: MLSMessage): Uint8Array {
    return encodeMlsMessage(commit)
  }

  decodeCommit(encoded: Uint8Array): MLSMessage {
    const decoded = decodeMlsMessage(encoded, 0)
    if (!decoded) throw new Error('Invalid MLS commit')
    return decoded[0]
  }

  encodeWelcome(welcome: Welcome): Uint8Array {
    return encodeWelcome(welcome)
  }

  decodeWelcome(encoded: Uint8Array): Welcome {
    const decoded = decodeWelcome(encoded, 0)
    if (!decoded) {
      throw new Error('Invalid MLS welcome')
    }
    return decoded[0]
  }

  async addMultipleMembers(
    state: ClientState,
    joiningMembers: KeyPackage[],
  ): Promise<AddMultipleMembersResult> {
    if (joiningMembers.length === 0) {
      throw new Error('addMultipleMembers requires at least one joining member')
    }
    const cipherSuite = await this.getCipherSuite()
    const addProposals: Proposal[] = joiningMembers.map((kp) => ({
      proposalType: 'add',
      add: { keyPackage: kp },
    }))
    const commit = await createCommit(
      { state, cipherSuite },
      {
        extraProposals: addProposals,
        ratchetTreeExtension: true,
        wireAsPublicMessage: true,
      },
    )
    commit.consumed.forEach(zeroOutUint8Array)
    if (!commit.welcome) {
      throw new Error('Add-multiple-members commit did not produce a welcome')
    }
    return {
      commit: commit.commit,
      welcome: commit.welcome,
      epoch: await this.buildStateResult(commit.newState),
    }
  }

  async removeMember(state: ClientState, removedLeafIndex: number): Promise<RemoveMemberResult> {
    if (!Number.isInteger(removedLeafIndex) || removedLeafIndex < 0) {
      throw new Error('removedLeafIndex must be a non-negative integer')
    }
    const cipherSuite = await this.getCipherSuite()
    const removeProposal: Proposal = {
      proposalType: 'remove',
      remove: { removed: removedLeafIndex },
    }
    const commit = await createCommit(
      { state, cipherSuite },
      {
        extraProposals: [removeProposal],
        ratchetTreeExtension: true,
        wireAsPublicMessage: true,
      },
    )
    commit.consumed.forEach(zeroOutUint8Array)
    return {
      commit: commit.commit,
      epoch: await this.buildStateResult(commit.newState),
    }
  }

  memberOf(keyPackage: KeyPackage): EpochMember {
    return readMember(keyPackage.leafNode)
  }

  keysOf({ leafNode }: KeyPackage): string[] {
    return [leafNode.hpkePublicKey, leafNode.signaturePublicKey].map(bufferToBase64)
  }

  keysIn(state: ClientState): string[] {
    return state.ratchetTree.flatMap((node) => {
      if (!node) return []
      const keys =
        node.nodeType === 'leaf'
          ? [node.leaf.hpkePublicKey, node.leaf.signaturePublicKey]
          : [node.parent.hpkePublicKey]
      return keys.map(bufferToBase64)
    })
  }

  members(state: ClientState): (EpochMember & { leafIndex: number })[] {
    return state.ratchetTree.flatMap((node, index) =>
      node?.nodeType === 'leaf' ? [{ ...readMember(node.leaf), leafIndex: index / 2 }] : [],
    )
  }

  async replaceMembers(
    state: ClientState,
    joining: KeyPackage[],
    leaving: number[],
  ): Promise<{ commit: MLSMessage; welcome?: Welcome; epoch: EpochStateResult }> {
    const { clientConfig, ...rest } = state
    const cipherSuite = await this.getCipherSuite()
    const commit = await createCommit(
      { state: { ...structuredClone(rest), clientConfig }, cipherSuite },
      {
        extraProposals: [
          ...leaving.map((removed): Proposal => ({ proposalType: 'remove', remove: { removed } })),
          ...joining.map((keyPackage): Proposal => ({ proposalType: 'add', add: { keyPackage } })),
        ],
        ratchetTreeExtension: true,
        wireAsPublicMessage: true,
      },
    )
    commit.consumed.forEach(zeroOutUint8Array)
    return {
      commit: commit.commit,
      welcome: commit.welcome,
      epoch: await this.buildStateResult(commit.newState),
    }
  }

  async joinFromWelcome(
    welcome: Welcome,
    keyPackage: KeyPackage,
    privateKeyPackage: PrivateKeyPackage,
    ratchetTree?: RatchetTree,
  ): Promise<EpochStateResult> {
    const cipherSuite = await this.getCipherSuite()
    const state = await joinGroup(
      welcome,
      keyPackage,
      privateKeyPackage,
      emptyPskIndex,
      cipherSuite,
      ratchetTree,
    )
    return this.buildStateResult(state)
  }

  async processCommit(state: ClientState, commit: MLSMessage): Promise<EpochStateResult> {
    if (commit.wireformat !== 'mls_public_message') {
      throw new Error('Expected mls_public_message for commit processing')
    }
    const cipherSuite = await this.getCipherSuite()
    const result = await processPublicMessage(
      state,
      commit.publicMessage,
      emptyPskIndex,
      cipherSuite,
    )
    result.consumed.forEach(zeroOutUint8Array)
    return this.buildStateResult(result.newState)
  }

  async exportMeetingSecret(state: ClientState): Promise<Uint8Array<ArrayBuffer>> {
    const cipherSuite = await this.getCipherSuite()
    const secret = await mlsExporter(
      state.keySchedule.exporterSecret,
      MEET_MLS_MEETING_SECRET_LABEL,
      new TextEncoder().encode(String(this.getMeetEpochNumber(state))),
      32,
      cipherSuite,
    )
    return new Uint8Array(secret)
  }

  private async buildStateResult(state: ClientState): Promise<EpochStateResult> {
    return {
      epochNumber: this.getMeetEpochNumber(state),
      state,
      meetingSecret: await this.exportMeetingSecret(state),
    }
  }

  private getMeetEpochNumber(state: ClientState): number {
    return Number(state.groupContext.epoch) + 1
  }

  private async getCipherSuite() {
    return getCiphersuiteImpl(getCiphersuiteFromName(MEET_MLS_CIPHERSUITE))
  }

  private buildCredential(input: EpochMemberInput): Credential {
    return {
      credentialType: 'basic',
      identity: new TextEncoder().encode(
        JSON.stringify({
          userId: input.userId,
          deviceId: input.deviceId,
          senderId: input.senderId,
          signingPubKey: input.signingPubKey,
        }),
      ),
    }
  }
}
