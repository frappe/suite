import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter, type RouteLocation, type Router } from 'vue-router'

import { routes as adminRoutes } from './adminRoutes'
import { routes } from './routes'

vi.mock('@/apps/mail/runtime', () => ({}))

const Stub = { render: () => null }

const makeRouter = () =>
  createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/mail', component: Stub, children: routes },
      { path: '/admin', component: Stub, children: adminRoutes },
    ],
  })

const resolveFollowingRedirect = (router: Router, to: string): RouteLocation => {
  const resolved = router.resolve(to)
  const redirect = resolved.matched.at(-1)?.redirect
  if (!redirect) return resolved
  return router.resolve(typeof redirect === 'function' ? redirect(resolved) : redirect)
}

describe('mail route matching', () => {
  it('bare /mail lands on the root shortcut', () => {
    const landed = resolveFollowingRedirect(makeRouter(), '/mail')
    expect(String(landed.name)).toBe('mail-root-shortcut')
  })

  it('sign-in, mime-message and print pages stay outside the shell', () => {
    const router = makeRouter()
    for (const path of [
      '/mail/login',
      '/mail/signup',
      '/mail/reset-password',
      '/mail/mime-message/m1',
      '/mail/account/a/print/t1',
    ])
      expect(router.resolve(path).meta.frame, path).toBe('none')
    expect(router.resolve('/mail/account/a/mailbox/inbox').meta.frame).toBeUndefined()
  })

  it('public pre-auth routes still resolve', () => {
    const router = makeRouter()
    expect(router.resolve('/mail/login').name).toBe('mail-login')
    expect(router.resolve('/mail/signup').name).toBe('mail-signup')
  })

  it('dashboard DMARC routes resolve as dashboard pages', () => {
    const router = makeRouter()
    const list = router.resolve('/admin/mail/dmarc')
    expect([list.name, list.meta.isDashboard]).toEqual(['mail-dmarc-reports', true])
    const detail = router.resolve('/admin/mail/dmarc/c1-dma1')
    expect([detail.name, detail.params.reportId]).toEqual(['mail-dmarc-report', 'c1-dma1'])
  })

  it('dashboard TLS routes resolve as dashboard pages', () => {
    const router = makeRouter()
    const list = router.resolve('/admin/mail/tls')
    expect([list.name, list.meta.isDashboard]).toEqual(['mail-tls-reports', true])
    const detail = router.resolve('/admin/mail/tls/c1-tls1')
    expect([detail.name, detail.params.reportId]).toEqual(['mail-tls-report', 'c1-tls1'])
  })

  it('the history links in settings open the one page for imports and exports', () => {
    const router = makeRouter()
    for (const link of [
      '/mail/imports-exports?tab=import',
      '/mail/imports-exports?tab=export&kind=mail',
    ])
      expect(router.resolve(link).name, link).toBe('mail-imports-exports')
  })

  it('each old exchange list opens the exports of its kind on the new page', () => {
    const router = makeRouter()
    for (const [path, kind] of [
      ['/mail/mail-exchanges', 'mail'],
      ['/mail/contacts-exchanges?operation=Export', 'contacts'],
      ['/mail/calendar-exchanges', 'calendar'],
    ]) {
      const landed = resolveFollowingRedirect(router, path)
      expect([landed.name, landed.query], path).toEqual([
        'mail-imports-exports',
        { tab: 'export', kind },
      ])
    }
    expect(router.resolve('/mail/mail-exchanges/MEX-1').name).toBe('mail-exchange')
  })

  it('account-scoped routes still resolve', () => {
    expect(makeRouter().resolve('/mail/account/ih/mailbox/a').name).toBe('mail-mailbox')
  })
})
