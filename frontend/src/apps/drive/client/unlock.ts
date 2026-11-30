import { api, client } from '@/api'
import type { ImperativeClient } from '@/platform/server-state/types'
import { TransportError } from '@/platform/transport'

import { driveLinks, type LinkStore } from './links'

export const LOCKOUT_MS = 15 * 60_000
export type UnlockOutcome =
  | {
      status: 'unlocked'
    }
  | {
      status: 'wrong-password'
    }
  | {
      status: 'locked-out'
      retryAfterMs: number
    }
  | {
      status: 'failed'
      message: string
    }
interface UnlockDependencies {
  client?: ImperativeClient
  links?: Pick<LinkStore, 'codeFor' | 'unlock'>
}
export async function unlockNode(
  node: string,
  password: string,
  dependencies: UnlockDependencies = {},
): Promise<UnlockOutcome> {
  const links = dependencies.links ?? driveLinks
  const token = links.codeFor(node)
  if (!token)
    return {
      status: 'failed',
      message: 'Open the share link again.',
    }
  try {
    const { ticket } = await (dependencies.client ?? client).mutation(
      api.drive.links.unlock,
      {
        token,
        password,
      },
      {
        silent: true,
      },
    )
    links.unlock(token, ticket)
    return {
      status: 'unlocked',
    }
  } catch (error) {
    if (!(error instanceof TransportError)) throw error
    if (error.status === 401 && error.type === 'DriveLocked')
      return {
        status: 'wrong-password',
      }
    if (error.status === 429)
      return {
        status: 'locked-out',
        retryAfterMs: error.retryAfterMs ?? LOCKOUT_MS,
      }
    return {
      status: 'failed',
      message: error.message,
    }
  }
}

export async function isDriveNodeLocked(node: string): Promise<boolean> {
  try {
    await client.query(api.drive.nodes.get, {
      node,
    })
    return false
  } catch (error) {
    return isDriveLocked(error)
  }
}

export function isDriveLocked(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('status' in error) || !('type' in error))
    return false
  const { status, type } = error
  return status === 401 && type === 'DriveLocked'
}
