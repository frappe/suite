import {
  contentTypes,
  createCommit,
  createGroup,
  decode,
  defaultCredentialTypes,
  defaultKeyPackageEqualityConfig,
  defaultKeyRetentionConfig,
  defaultLifetimeConfig,
  defaultPaddingConfig,
  defaultProposalTypes,
  encode,
  generateKeyPackage,
  getCiphersuiteImpl,
  isDefaultCredential,
  joinGroup,
  keyPackageDecoder,
  keyPackageEncoder,
  mlsExporter,
  mlsMessageDecoder,
  mlsMessageEncoder,
  nodeTypes,
  processPublicMessage,
  protocolVersions,
  wireformats,
  zeroOutUint8Array,
  type ClientState,
  type Credential,
  type KeyPackage,
  type Lifetime,
  type MlsContext,
  type MlsMessage,
  type PrivateKeyPackage,
  type Proposal,
  type Welcome,
} from 'ts-mls'

import { isUnknownRecord } from '../../types'
import { bufferToBase64 } from './e2eePrimitives'

const MEET_MLS_CIPHERSUITE = 'MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519'
const MEET_MLS_MEETING_SECRET_LABEL = 'meet-e2ee|meeting-secret|v1'

const NEVER_EXPIRES: Lifetime = { notBefore: 0n, notAfter: 2n ** 63n - 1n }

const WELCOME_HEADER = Uint8Array.of(0, protocolVersions.mls10, 0, wireformats.mls_welcome)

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
  if (
    !isDefaultCredential(credential) ||
    credential.credentialType !== defaultCredentialTypes.basic
  )
    throw new Error('Invalid MLS credential')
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
  state: ClientState
  meetingSecret: Uint8Array<ArrayBuffer>
}

export type EpochKeyPackage = {
  publicPackage: KeyPackage
  privatePackage: PrivateKeyPackage
}

export class TsMlsEpochProtocolProvider {
  async createGenesisEpoch(
    input: EpochMemberInput,
    offered?: EpochKeyPackage,
  ): Promise<EpochStateResult> {
    const keyPackage = offered ?? (await this.generateKeyPackage(input))
    const state = await createGroup({
      context: await this.getContext(),
      groupId: new TextEncoder().encode(input.groupId),
      keyPackage: keyPackage.publicPackage,
      privateKeyPackage: keyPackage.privatePackage,
    })
    return this.buildStateResult(state)
  }

  async generateKeyPackage(input: EpochMemberInput): Promise<EpochKeyPackage> {
    return generateKeyPackage({
      credential: this.buildCredential(input),
      lifetime: NEVER_EXPIRES,
      cipherSuite: await this.getCipherSuite(),
    })
  }

  encodeKeyPackage(keyPackage: KeyPackage): Uint8Array {
    return encode(keyPackageEncoder, keyPackage)
  }

  decodeKeyPackage(encoded: Uint8Array): KeyPackage {
    const decoded = decode(keyPackageDecoder, encoded)
    if (!decoded) throw new Error('Invalid MLS key package')
    return decoded
  }

  encodeCommit(commit: MlsMessage): Uint8Array {
    return encode(mlsMessageEncoder, commit)
  }

  decodeCommit(encoded: Uint8Array): MlsMessage {
    const decoded = decode(mlsMessageDecoder, encoded)
    if (!decoded) throw new Error('Invalid MLS commit')
    return decoded
  }

  encodeWelcome(welcome: Welcome): Uint8Array {
    const message = encode(mlsMessageEncoder, {
      version: protocolVersions.mls10,
      wireformat: wireformats.mls_welcome,
      welcome,
    })
    return message.slice(WELCOME_HEADER.length)
  }

  decodeWelcome(encoded: Uint8Array): Welcome {
    const message = new Uint8Array(WELCOME_HEADER.length + encoded.length)
    message.set(WELCOME_HEADER)
    message.set(encoded, WELCOME_HEADER.length)
    const decoded = decode(mlsMessageDecoder, message)
    if (decoded?.wireformat !== wireformats.mls_welcome) throw new Error('Invalid MLS welcome')
    return decoded.welcome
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
        node.nodeType === nodeTypes.leaf
          ? [node.leaf.hpkePublicKey, node.leaf.signaturePublicKey]
          : [node.parent.hpkePublicKey]
      return keys.map(bufferToBase64)
    })
  }

  members(state: ClientState): (EpochMember & { leafIndex: number })[] {
    return state.ratchetTree.flatMap((node, index) =>
      node?.nodeType === nodeTypes.leaf ? [{ ...readMember(node.leaf), leafIndex: index / 2 }] : [],
    )
  }

  async replaceMembers(
    state: ClientState,
    joining: KeyPackage[],
    leaving: number[],
  ): Promise<{ commit: MlsMessage; welcome?: Welcome; epoch: EpochStateResult }> {
    const commit = await createCommit({
      context: await this.getContext(),
      state: structuredClone(state),
      extraProposals: [
        ...leaving.map((removed): Proposal => ({
          proposalType: defaultProposalTypes.remove,
          remove: { removed },
        })),
        ...joining.map((keyPackage): Proposal => ({
          proposalType: defaultProposalTypes.add,
          add: { keyPackage },
        })),
      ],
      ratchetTreeExtension: true,
      wireAsPublicMessage: true,
    })
    commit.consumed.forEach(zeroOutUint8Array)
    return {
      commit: commit.commit,
      welcome: commit.welcome?.welcome,
      epoch: await this.buildStateResult(commit.newState),
    }
  }

  async joinFromWelcome(
    welcome: Welcome,
    keyPackage: KeyPackage,
    privateKeyPackage: PrivateKeyPackage,
  ): Promise<EpochStateResult> {
    const state = await joinGroup({
      context: await this.getContext(),
      welcome,
      keyPackage,
      privateKeys: privateKeyPackage,
    })
    return this.buildStateResult(state)
  }

  async processCommit(state: ClientState, commit: MlsMessage): Promise<EpochStateResult> {
    if (
      commit.wireformat !== wireformats.mls_public_message ||
      commit.publicMessage.content.contentType !== contentTypes.commit
    )
      throw new Error('Expected a public MLS commit')
    const result = await processPublicMessage({
      context: await this.getContext(),
      state,
      publicMessage: commit.publicMessage,
    })
    result.consumed.forEach(zeroOutUint8Array)
    return this.buildStateResult(result.newState)
  }

  private async buildStateResult(state: ClientState): Promise<EpochStateResult> {
    const secret = await mlsExporter(
      state.keySchedule.exporterSecret,
      MEET_MLS_MEETING_SECRET_LABEL,
      new TextEncoder().encode(String(state.groupContext.epoch + 1n)),
      32,
      await this.getCipherSuite(),
    )
    return { state, meetingSecret: new Uint8Array(secret) }
  }

  private async getCipherSuite() {
    return getCiphersuiteImpl(MEET_MLS_CIPHERSUITE)
  }

  private async getContext(): Promise<MlsContext> {
    return {
      cipherSuite: await this.getCipherSuite(),
      authService: { validateCredentialBatch: async () => ({ kind: 'ok' }), batchSize: 32 },
      clientConfig: {
        keyPackageEqualityConfig: defaultKeyPackageEqualityConfig,
        keyRetentionConfig: defaultKeyRetentionConfig,
        lifetimeConfig: {
          ...defaultLifetimeConfig,
          maximumTotalLifetime: 2n ** 64n - 1n,
        },
        paddingConfig: defaultPaddingConfig,
      },
    }
  }

  private buildCredential(input: EpochMemberInput): Credential {
    return {
      credentialType: defaultCredentialTypes.basic,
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
