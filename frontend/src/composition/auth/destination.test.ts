import { expect, it } from 'vitest'

import { signInDestination } from '@/composition/auth/destination'

it('returns people to the page they asked for, and never to another site', () => {
  expect(signInDestination('/drive/recent?tab=1#top')).toBe('/drive/recent?tab=1#top')
  expect(signInDestination(`https://${window.location.host}/api/method/authorize?a=1`)).toBe(
    '/api/method/authorize?a=1',
  )
  for (const outside of [
    'https://evil.example/x',
    '//evil.example/x',
    '/\\evil.example/x',
    '/\t/evil.example/x',
    '/.//evil.example/x',
    '/a/..//evil.example/x',
    '/%2e//evil.example/x',
    '//[::1',
    'javascript:alert(1)',
    '/login?redirect-to=/login',
    undefined,
  ])
    expect(signInDestination(outside)).toBe('/home')
})
