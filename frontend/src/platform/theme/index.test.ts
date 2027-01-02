import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import type { Session } from '@/platform/session'

import { createTheme, cycleThemeAndAnnounce } from './index'

const shownToasts: Array<{ kind: string; message: string; options?: { id?: string } }> = []
vi.mock('@/platform/feedback', () => ({
  toast: {
    success: (message: string, options?: { id?: string }) =>
      shownToasts.push({ kind: 'success', message, options }),
    error: (message: string, options?: { id?: string }) =>
      shownToasts.push({ kind: 'error', message, options }),
  },
}))

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('theme', () => {
  it('applies and restores scoped overrides without changing the saved mode', async () => {
    document.documentElement.setAttribute('data-theme-mode', 'light')
    const theme = createTheme()
    const releaseDark = theme.withOverride('dark')
    expect(theme.savedMode.value).toBe('light')
    expect(theme.resolvedMode.value).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    releaseDark()
    expect(theme.resolvedMode.value).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('cycles the guest preference without making a server request', async () => {
    document.cookie = 'user_id=Guest; path=/'
    document.documentElement.setAttribute('data-theme-mode', 'light')
    const theme = createTheme()
    await theme.cycle()
    expect(theme.savedMode.value).toBe('dark')
  })

  it('announces repeated theme changes in one toast', async () => {
    document.cookie = 'user_id=Guest; path=/'
    document.documentElement.setAttribute('data-theme-mode', 'light')
    shownToasts.length = 0
    await cycleThemeAndAnnounce()
    await cycleThemeAndAnnounce()
    expect(shownToasts.map((shown) => shown.kind)).toEqual(['success', 'success'])
    expect(shownToasts[0]?.message).not.toBe(shownToasts[1]?.message)
    expect(shownToasts[0]?.options?.id).toBeTruthy()
    expect(shownToasts[1]?.options?.id).toBe(shownToasts[0]?.options?.id)
  })

  it('reads and writes the Frappe User desk_theme preference', async () => {
    const request = vi.fn<
      (
        operation: { id: string },
        input: Record<string, unknown>,
      ) => Promise<{ desk_theme?: string | null } | undefined>
    >(async (operation) =>
      operation.id === 'frappe.user.get_theme' ? { desk_theme: 'Automatic' } : undefined,
    )
    const session = fromPartial<Session>({
      user: ref({ id: 'user@example.com', fullName: 'User', avatar: null }),
    })
    const theme = createTheme({
      preferences: {
        read: async () => (await request({ id: 'frappe.user.get_theme' }, {})) ?? {},
        save: (theme) => request({ id: 'frappe.user.switch_theme' }, { theme }),
      },
      session,
    })
    await theme.initialize()
    expect(theme.savedMode.value).toBe('automatic')
    await theme.set('dark')
    expect(request.mock.calls.at(-1)?.[0]).toMatchObject({ id: 'frappe.user.switch_theme' })
    expect(request.mock.calls.at(-1)?.[1]).toEqual({ theme: 'Dark' })
  })

  it('resolves automatic mode when the system appearance changes', async () => {
    let listener: ((event: MediaQueryListEvent) => void) | undefined
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() =>
        fromPartial<MediaQueryList>({
          matches: false,
          addEventListener: (_event: string, handler: EventListenerOrEventListenerObject) => {
            listener = fromPartial<(event: MediaQueryListEvent) => void>(handler)
          },
        }),
      ),
    )
    document.documentElement.setAttribute('data-theme-mode', 'automatic')
    const theme = createTheme()
    expect(theme.resolvedMode.value).toBe('light')
    listener?.(fromPartial<MediaQueryListEvent>({ matches: true }))
    expect(theme.resolvedMode.value).toBe('dark')
    expect(document.documentElement.style.colorScheme).toBe('dark')
  })

  it('keeps nested overrides scoped and restores the latest remaining mode', () => {
    document.documentElement.setAttribute('data-theme-mode', 'light')
    const theme = createTheme()
    const releaseDark = theme.withOverride('dark')
    const releaseLight = theme.withOverride('light')
    expect(theme.resolvedMode.value).toBe('light')
    releaseLight()
    expect(theme.resolvedMode.value).toBe('dark')
    releaseDark()
    expect(theme.resolvedMode.value).toBe('light')
  })

  it('rolls back a saved preference when the server rejects it', async () => {
    const request = vi.fn(async (..._args: unknown[]) => {
      throw new Error('offline')
    })
    const session = fromPartial<Session>({
      user: ref({ id: 'user@example.com', fullName: 'User', avatar: null }),
    })
    document.documentElement.setAttribute('data-theme-mode', 'light')
    const theme = createTheme({
      preferences: {
        read: () => request({ id: 'frappe.user.get_theme' }, {}),
        save: (theme) => request({ id: 'frappe.user.switch_theme' }, { theme }),
      },
      session,
    })
    await expect(theme.set('dark')).resolves.toBe(false)
    expect(theme.savedMode.value).toBe('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('initializes the server preference once', async () => {
    const request = vi.fn(async (..._args: unknown[]) => ({ desk_theme: 'Dark' }))
    const session = fromPartial<Session>({
      user: ref({ id: 'user@example.com', fullName: 'User', avatar: null }),
    })
    const theme = createTheme({
      preferences: {
        read: () => request({ id: 'frappe.user.get_theme' }, {}),
        save: (theme) => request({ id: 'frappe.user.switch_theme' }, { theme }),
      },
      session,
    })
    await Promise.all([theme.initialize(), theme.initialize()])
    expect(request).toHaveBeenCalledOnce()
    expect(theme.savedMode.value).toBe('dark')
  })
})
