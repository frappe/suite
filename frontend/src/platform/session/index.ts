import { computed, readonly, ref, type Ref } from 'vue'

import { transport as defaultTransport, type Transport } from '@/platform/transport'
import { api } from '@/platform/transport/api'

export type SessionStatus = 'loading' | 'guest' | 'authenticated'

export interface SessionUser {
  id: string
  fullName: string
  avatar: string | null
  timeZone: string | null
  email?: string
  [key: string]: unknown
}

export interface SessionCapabilities {
  jmap: boolean
  systemManager: boolean
  suiteAdmin?: boolean
  frappeAccount?: boolean
  member?: boolean
  multipleAccounts?: boolean
}

export type PlatformCapability = keyof SessionCapabilities

export interface Session {
  status: Readonly<Ref<SessionStatus>>
  user: Readonly<Ref<SessionUser | null>>
  capabilities: Readonly<Ref<SessionCapabilities>>
  login(email: string, password: string): Promise<void>
  logout(): Promise<void>
  switchAccount(n: number): Promise<void>
  beginAddAccount(): Promise<void>
  watchAccountChanges(reload: () => void): () => void
  refresh(): Promise<void>
  expire(): void
  onLogout(cleanup: () => Promise<void> | void, options?: { whileSignedIn?: boolean }): () => void
}

type AccountResponse = Record<string, unknown> & {
  name?: string
  id?: string
  email?: string
  full_name?: string
  fullName?: string
  avatar?: string | null
  user_image?: string | null
  time_zone?: string | null
  roles?: string[] | { system_manager?: boolean; suite_admin?: boolean; suite_guest?: boolean }
  is_jmap_configured?: boolean
  frappe_account?: boolean
  allow_multiple_accounts?: boolean
  capabilities?: Partial<SessionCapabilities>
}

const ACCOUNT_CHANNEL = 'frappe_multi_account'
export const ACCOUNT_REQUEST_PATH = '/api/suite/account'
let accountReader: (() => Promise<AccountResponse | null>) | undefined
export function registerAccountReader(reader: () => Promise<AccountResponse | null>): void {
  accountReader = reader
}

export function createSession(client: Transport = defaultTransport): Session {
  const cookies = readCookies()
  const cookieId = sessionIdFromCookies(cookies)
  const status = ref<SessionStatus>(cookieId ? 'loading' : 'guest')
  const user = ref<SessionUser | null>(cookieId ? cookieUser(cookieId, cookies) : null)
  const capabilities = ref<SessionCapabilities>({ jmap: false, systemManager: false })
  let refreshPromise: Promise<void> | null = null
  let generation = 0
  const logoutCleanups = new Set<() => Promise<void> | void>()
  const signedInLogoutCleanups = new Set<() => Promise<void> | void>()
  let accountChannel: BroadcastChannel | null = null

  async function refresh(): Promise<void> {
    if (refreshPromise) return refreshPromise
    if (!sessionIdFromCookies(readCookies()) && !user.value) {
      status.value = 'guest'
      return
    }
    if (status.value !== 'authenticated') status.value = 'loading'
    const refreshGeneration = generation
    const read: Promise<AccountResponse | null> =
      client === defaultTransport && accountReader
        ? accountReader()
        : client.request(api.account.get, {})
    refreshPromise = read
      .then((account) => {
        if (refreshGeneration !== generation) return
        if (!account) {
          user.value = null
          capabilities.value = { jmap: false, systemManager: false }
          status.value = 'guest'
          return
        }
        const id =
          string(account.id) ?? string(account.name) ?? string(account.email) ?? user.value?.id
        if (!id || id === 'Guest') {
          user.value = null
          capabilities.value = { jmap: false, systemManager: false }
          status.value = 'guest'
          return
        }
        user.value = {
          ...account,
          id,
          email: string(account.email) ?? undefined,
          fullName:
            string(account.fullName) ?? string(account.full_name) ?? user.value?.fullName ?? id,
          avatar:
            string(account.avatar) ?? string(account.user_image) ?? user.value?.avatar ?? null,
          timeZone: string(account.time_zone),
        }
        capabilities.value = {
          member: !(Array.isArray(account.roles)
            ? account.roles.includes('Suite Guest')
            : account.roles?.suite_guest),
          suiteAdmin:
            id === 'Administrator' ||
            (Array.isArray(account.roles)
              ? account.roles.includes('Suite Admin')
              : !!account.roles?.suite_admin),
          jmap: account.capabilities?.jmap ?? !!account.is_jmap_configured,
          frappeAccount: !!account.frappe_account,
          multipleAccounts: !!account.allow_multiple_accounts,
          systemManager:
            account.capabilities?.systemManager ??
            (Array.isArray(account.roles)
              ? account.roles.includes('System Manager')
              : !!account.roles?.system_manager),
        }
        status.value = 'authenticated'
      })
      .catch(() => {
        if (refreshGeneration !== generation) return
        status.value = user.value ? 'authenticated' : 'guest'
      })
      .finally(() => {
        if (refreshGeneration === generation) refreshPromise = null
      })
    return refreshPromise
  }

  function expire(): void {
    generation += 1
    refreshPromise = null
    user.value = null
    capabilities.value = { jmap: false, systemManager: false }
    status.value = 'guest'
  }

  async function login(email: string, password: string): Promise<void> {
    expire()
    await client.request(api.auth.login, { usr: email, pwd: password })
    const cookiesAfterLogin = readCookies()
    const id = sessionIdFromCookies(cookiesAfterLogin) ?? email
    user.value = cookieUser(id, cookiesAfterLogin)
    status.value = 'loading'
    await refresh()
  }

  async function leaveAccount(leave: () => Promise<unknown>): Promise<void> {
    await Promise.allSettled([...signedInLogoutCleanups].map(async (cleanup) => cleanup()))
    await leave()
    await Promise.allSettled([...logoutCleanups].map(async (cleanup) => cleanup()))
    expire()
  }

  async function logout(): Promise<void> {
    await leaveAccount(() => client.request(api.auth.logout, {}))
  }

  async function switchAccount(n: number): Promise<void> {
    await leaveAccount(() => client.request(api.signedInAccounts.switch, { n }))
    otherTabs()?.postMessage('changed')
  }

  async function beginAddAccount(): Promise<void> {
    await leaveAccount(() => client.request(api.signedInAccounts.beginAdd, {}))
    otherTabs()?.postMessage('changed')
  }

  function otherTabs(): BroadcastChannel | null {
    if (typeof BroadcastChannel === 'undefined') return null
    accountChannel ??= new BroadcastChannel(ACCOUNT_CHANNEL)
    return accountChannel
  }

  function watchAccountChanges(reload: () => void): () => void {
    const channel = otherTabs()
    channel?.addEventListener('message', reload)
    const reloadIfChanged = () => {
      const signedIn = sessionIdFromCookies(readCookies())
      if (signedIn && user.value && signedIn !== user.value.id) reload()
    }
    const reloadIfShownAndChanged = () => {
      if (document.visibilityState === 'visible') reloadIfChanged()
    }
    window.addEventListener('focus', reloadIfChanged)
    document.addEventListener('visibilitychange', reloadIfShownAndChanged)
    return () => {
      channel?.removeEventListener('message', reload)
      window.removeEventListener('focus', reloadIfChanged)
      document.removeEventListener('visibilitychange', reloadIfShownAndChanged)
    }
  }

  function onLogout(
    cleanup: () => Promise<void> | void,
    options: { whileSignedIn?: boolean } = {},
  ): () => void {
    const cleanups = options.whileSignedIn ? signedInLogoutCleanups : logoutCleanups
    cleanups.add(cleanup)
    return () => {
      cleanups.delete(cleanup)
    }
  }

  if (cookieId) void refresh()

  return {
    status: readonly(status),
    user: readonly(user),
    capabilities: readonly(capabilities),
    login,
    logout,
    switchAccount,
    beginAddAccount,
    watchAccountChanges,
    refresh,
    expire,
    onLogout,
  }
}

const singleton = createSession()

export function useSession(): Session {
  return singleton
}

export function missingCapabilities(
  required: readonly PlatformCapability[] = [],
  session: Session = singleton,
): PlatformCapability[] {
  return required.filter((capability) => !session.capabilities.value[capability])
}

export function hasCapabilities(
  required: readonly PlatformCapability[] = [],
  session: Session = singleton,
): boolean {
  return missingCapabilities(required, session).length === 0
}

export const isAuthenticated = computed(() => singleton.status.value === 'authenticated')

export function getCookieSessionUser(): string | null {
  return sessionIdFromCookies(readCookies())
}

function readCookies(): Record<string, string> {
  if (typeof document === 'undefined') return {}
  return Object.fromEntries(
    document.cookie
      .split('; ')
      .filter(Boolean)
      .map((entry) => {
        const [key, ...value] = entry.split('=')
        return [key, decodeURIComponent(value.join('='))]
      }),
  )
}

function sessionIdFromCookies(cookies: Record<string, string>): string | null {
  const id = cookies.user_id
  return id && id !== 'Guest' ? id : null
}

function cookieUser(id: string, cookies: Record<string, string>): SessionUser {
  return {
    id,
    fullName: cookies.full_name || id,
    avatar: cookies.user_image || null,
    timeZone: null,
  }
}

function string(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null
}
