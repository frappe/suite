import { afterEach, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, ref } from 'vue'
import { createRouter, createWebHistory, RouterView } from 'vue-router'

import { leavePage } from '.'
import { useDismissOnBack } from '../../../../node_modules/frappe-ui/src/composables/useDismissOnBack'

let app: ReturnType<typeof createApp> | undefined
afterEach(() => {
  app?.unmount()
  vi.restoreAllMocks()
})

function dropMovesMadeWhileOneIsUnderWay() {
  const go = history.go.bind(history)
  let isMoving = false
  vi.spyOn(history, 'go').mockImplementation((delta) => {
    if (isMoving) return
    isMoving = true
    window.addEventListener('popstate', () => (isMoving = false), { once: true })
    go(delta)
  })
}

it('leaves the page once from a menu sheet that closes with the same tap', async () => {
  const sheet = ref(false)
  const page = defineComponent({
    setup() {
      useDismissOnBack(sheet, () => (sheet.value = false))
      return () => h('div')
    },
  })
  const router = createRouter({
    history: createWebHistory(),
    routes: [{ path: '/:page', component: page }],
  })
  await router.push('/home')
  await router.push('/inbox')
  await router.push('/compose')
  app = createApp({ render: () => h(RouterView) }).use(router)
  app.mount(document.createElement('div'))
  await router.isReady()

  sheet.value = true
  await vi.waitFor(() => expect(history.state.frappeUIOverlays).toHaveLength(1))
  dropMovesMadeWhileOneIsUnderWay()
  sheet.value = false
  await leavePage(router)

  await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/inbox'))
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(router.currentRoute.value.path).toBe('/inbox')
})
