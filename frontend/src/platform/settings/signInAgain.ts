import { showSettings } from '@/platform/settings'

export const SOCIAL_DESTINATION = 'suite-login-destination'
export const CONFIRMING_USER = 'suite-confirming-user'
export const OPENS_SECURITY = 'open-security'

export function leaveToSignInAgain(authUrl: string, destination: string, user: string): void {
  sessionStorage.setItem(SOCIAL_DESTINATION, destination)
  sessionStorage.setItem(CONFIRMING_USER, user)
  window.location.assign(authUrl)
}

export function forgetSignInAgain(): void {
  sessionStorage.removeItem(SOCIAL_DESTINATION)
  sessionStorage.removeItem(CONFIRMING_USER)
}

export function pageToReturnTo(): string {
  const url = new URL(window.location.href)
  if (showSettings.value) url.searchParams.set(OPENS_SECURITY, '1')
  return url.pathname + url.search + url.hash
}
