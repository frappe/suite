import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick } from 'vue'

import { translationPlugin } from '@/platform/translation'

import LocalSignupForm from './LocalSignupForm.vue'

vi.mock('frappe-ui', () => ({
  Alert: defineComponent({
    props: ['title', 'description'],
    template: '<div role="alert">{{ title }} {{ description }}</div>',
  }),
  Button: defineComponent({
    props: ['label'],
    template: '<button type="submit">{{ label }}</button>',
  }),
  ErrorMessage: defineComponent({
    props: ['message'],
    template: '<p v-if="message" role="status">{{ message }}</p>',
  }),
  FormControl: defineComponent({
    props: ['modelValue', 'description'],
    emits: ['update:modelValue'],
    template: `<label>{{ description }}<input :value="modelValue"
      @input="$emit('update:modelValue', $event.target.value)" /></label>`,
  }),
}))

const server = vi.hoisted(() => {
  type SignupServerState = { requests: unknown[]; error: string }
  const state: SignupServerState = { requests: [], error: '' }
  globalThis.fetch = async (url: RequestInfo | URL, init: RequestInit = {}) => {
    state.requests.push({ path: String(url), body: JSON.parse(String(init.body)) })
    if (state.error)
      return new Response(JSON.stringify({ errors: [{ type: state.error, message: 'Raw' }] }), {
        status: 500,
      })
    return new Response(JSON.stringify({ data: null }))
  }
  return state
})

let app: ReturnType<typeof createApp> | undefined
afterEach(() => {
  app?.unmount()
  document.body.innerHTML = ''
  server.requests = []
  server.error = ''
})
async function signUp(email: string) {
  const element = document.createElement('div')
  document.body.append(element)
  app = createApp(LocalSignupForm, { domains: ['example.com'] }).use(translationPlugin)
  app.mount(element)
  expect(element.textContent).toContain('Sign up with your email at example.com.')
  const input = element.querySelector('input')!
  input.value = email
  input.dispatchEvent(new Event('input'))
  await nextTick()
  element.querySelector('form')!.dispatchEvent(new Event('submit'))
  return element
}

it('asks for an invitation to the visitor’s own email and tells them to check their inbox', async () => {
  const element = await signUp(' dana@example.com ')

  await vi.waitFor(() =>
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'If dana@example.com can sign up, we sent it a link to finish.',
    ),
  )
  expect(server.requests).toEqual([
    { path: '/api/suite/signup', body: { email: 'dana@example.com' } },
  ])
  expect(element.querySelector('form')).toBeNull()
})

it('says who can fix it when the site cannot send email', async () => {
  server.error = 'OutgoingEmailError'
  const element = await signUp('dana@example.com')

  await vi.waitFor(() =>
    expect(element.querySelector('[role="status"]')?.textContent).toBe(
      'This site cannot send email yet. Ask its administrator to set up outgoing email.',
    ),
  )
  expect(element.querySelector('[role="alert"]')).toBeNull()
})
