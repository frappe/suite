import { fromBase64 } from './storedState'

interface VersionConversion {
  state?: string
  reason?: string
  pending?: boolean
}

export type ConvertedState =
  | { state: Uint8Array }
  | { refused: string | null }
  | { isPending: true }

const ASK_EVERY_MS = 2000
const WAIT_MS = 150_000

export async function askUntilConverted(
  ask: () => Promise<VersionConversion>,
): Promise<ConvertedState> {
  const giveUpAt = Date.now() + WAIT_MS
  let converted = await ask()
  while (converted.pending) {
    if (Date.now() >= giveUpAt) {
      return { isPending: true }
    }

    await new Promise((resolve) => setTimeout(resolve, ASK_EVERY_MS))
    converted = await ask()
  }

  if (!converted.state) {
    return { refused: converted.reason ?? null }
  }

  return { state: fromBase64(converted.state) }
}
