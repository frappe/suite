import type { Session } from '@/platform/session'
import type { Operation } from '@/platform/transport'

type Invalidate = (matches: (reference: Operation) => boolean) => void

export function subscribeSessionRevocation(
  realtime: { subscribe(event: string, listener: () => void): () => void; close(): void },
  invalidate: Invalidate,
  session: Pick<Session, 'refresh' | 'status'>,
  redirect: (url: string) => void = (url) => window.location.assign(url),
): () => void {
  return realtime.subscribe('suite_session_revoked', () => {
    invalidate(
      (reference) => reference.id === 'account_get' || reference.id === 'account_sessions_list',
    )
    void session
      .refresh()
      .then(() => {
        invalidate((reference) => reference.id === 'account_get')
        return session.refresh()
      })
      .then(() => {
        if (session.status.value === 'guest') {
          realtime.close()
          if (window.location.pathname !== '/login') {
            const dest = encodeURIComponent(
              window.location.pathname + window.location.search + window.location.hash,
            )
            redirect(`/login?redirect-to=${dest}`)
          }
        }
      })
  })
}
