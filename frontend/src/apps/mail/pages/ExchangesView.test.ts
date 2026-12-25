import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'

import { translate } from '@/platform/translation'

import ExchangesView from './ExchangesView.vue'

const answers = vi.hoisted((): (() => void)[] => [])
const asked = vi.hoisted((): string[] => [])
vi.hoisted(() => {
  globalThis.fetch = (input) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url.includes('/exchanges?'))
      asked.push(new URL(url, 'http://x').searchParams.get('operation') ?? '')
    return url.includes('/exchanges?')
      ? new Promise<Response>((resolve) =>
          answers.push(() =>
            resolve(
              new Response(JSON.stringify({ data: { items: [], total: 0 } }), {
                headers: { 'Content-Type': 'application/json' },
              }),
            ),
          ),
        )
      : Promise.resolve(new Response(JSON.stringify({ message: {} })))
  }
})

const slot = vi.hoisted(() => ({ template: '<div><slot /></div>' }))
vi.mock('frappe-ui', () => ({
  Badge: slot,
  Breadcrumbs: slot,
  ErrorMessage: slot,
  FormControl: slot,
  Skeleton: defineComponent({ template: '<i />' }),
  Tabs: defineComponent({
    props: ['tabs'],
    template:
      '<div><button v-for="tab in tabs" :key="tab.value" role="tab">{{ tab.label }}</button><slot name="tab-panel" /></div>',
  }),
  toast: {},
}))

const apps: ReturnType<typeof createApp>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) app.unmount()
  document.body.innerHTML = ''
  answers.length = 0
  asked.length = 0
})

async function mount(kind: 'mail' | 'contacts' | 'calendar', path = '/') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { render: () => null } }],
  })
  await router.push(path)
  const element = document.createElement('div')
  document.body.append(element)
  const app = createApp({ render: () => h(ExchangesView, { kind }) })
  app.config.globalProperties.__ = translate
  app.use(createPinia())
  app.use(router)
  apps.push(app)
  app.mount(element)
  return element
}

describe.each([
  ['mail', 'No mail exchanges found.'],
  ['contacts', 'No contacts exchanges found.'],
  ['calendar', 'No calendar exchanges found.'],
] as const)('%s exchanges list', (kind, emptyText) => {
  it('shows it is loading, not empty, until the list arrives', async () => {
    const element = await mount(kind)
    await vi.waitFor(() => expect(answers).toHaveLength(1))

    expect(element.querySelector('[aria-busy="true"]')).not.toBeNull()
    expect(element.textContent).not.toContain(emptyText)

    answers[0]()
    await vi.waitFor(() => expect(element.textContent).toContain(emptyText))
    expect(element.querySelector('[aria-busy="true"]')).toBeNull()
  })
})

it('lists exports only, whatever tab an old link asks for', async () => {
  const tabs = (element: HTMLElement) =>
    Array.from(element.querySelectorAll('[role="tab"]'), (tab) => tab.textContent)

  const mail = await mount('mail', '/?operation=Import')
  await vi.waitFor(() => expect(asked).toEqual(['Export']))
  expect(tabs(mail)).toEqual(['Export'])

  asked.length = 0
  const contacts = await mount('contacts', '/?operation=Import')
  await vi.waitFor(() => expect(asked).toEqual(['Export']))
  expect(tabs(contacts)).toEqual(['Export'])
})
