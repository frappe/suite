import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { subscribeSessionRevocation } from '@/composition/sessionRevocation'
import type { SessionStatus } from '@/platform/session'

function createHarness(nextStatus: SessionStatus) {
  let listener: (() => void) | undefined
  const close = vi.fn()
  const invalidate = vi.fn()
  const redirect = vi.fn()
  const status = ref<SessionStatus>('authenticated')
  const refresh = vi.fn(async () => {
    status.value = nextStatus
  })

  subscribeSessionRevocation(
    {
      subscribe: (_event, cb) => {
        listener = cb
        return () => {}
      },
      close,
    },
    invalidate,
    { refresh, status },
    redirect,
  )

  return {
    fire: async () => {
      listener?.()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    },
    close,
    invalidate,
    redirect,
    refresh,
  }
}

describe('subscribeSessionRevocation', () => {
  it('closes realtime and redirects with query and hash when revoked', async () => {
    window.history.replaceState({}, '', '/drive/folder?tab=shared#details')
    const harness = createHarness('guest')
    await harness.fire()

    expect(harness.invalidate).toHaveBeenCalledTimes(2)
    expect(harness.refresh).toHaveBeenCalledTimes(2)
    expect(harness.close).toHaveBeenCalledTimes(1)
    expect(harness.redirect).toHaveBeenCalledWith(
      `/login?redirect-to=${encodeURIComponent('/drive/folder?tab=shared#details')}`,
    )
  })

  it('keeps unaffected sessions active without closing realtime or redirecting', async () => {
    const harness = createHarness('authenticated')
    await harness.fire()

    expect(harness.refresh).toHaveBeenCalledTimes(2)
    expect(harness.close).not.toHaveBeenCalled()
    expect(harness.redirect).not.toHaveBeenCalled()
  })
})
