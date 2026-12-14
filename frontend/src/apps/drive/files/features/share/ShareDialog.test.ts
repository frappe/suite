import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'

import ShareDialog from './ShareDialog.vue'

const { fromPartial } = await vi.hoisted(() => import('@total-typescript/shoehorn'))

const state = vi.hoisted(() => ({
  asked: fromPartial<string[]>([]),
  answer: true,
  allowPublicLinks: true,
  node: fromPartial<{ name: string; title: string; kind: string } | null>(null),
  public: fromPartial<{ state: string } | null>(null),
}))

vi.mock('frappe-ui', async () => {
  const { defineComponent: define, h: render } = await import('vue')
  return {
    Button: define({ setup: () => () => render('button') }),
    BottomSheet: define({ setup: () => () => null }),
    Skeleton: define({ setup: () => () => null }),
    Dialog: define({
      props: { open: Boolean },
      emits: ['update:open'],
      setup: (props, { emit, slots }) => {
        return () =>
          props.open
            ? render('div', [
                render('button', {
                  'aria-label': 'Close',
                  onClick: () => emit('update:open', false),
                }),
                slots.default?.(),
                slots.actions?.(),
              ])
            : null
      },
    }),
  }
})
vi.mock('@vueuse/core', async () => {
  const { ref: state } = await import('vue')
  return { useMediaQuery: () => state(false) }
})
vi.mock('@/api', () => ({ api: {}, client: {} }))
vi.mock('@/platform/workspace', async () => {
  const { ref: value } = await import('vue')
  return {
    useWorkspace: () => ({
      workspaceName: value(''),
      allowPublicLinks: value(state.allowPublicLinks),
    }),
  }
})
vi.mock('@/apps/drive', () => ({ driveNodeRoute: () => ({ path: '/d/node' }) }))
vi.mock('@/platform/session', () => ({ useSession: () => ({ user: { value: { id: 'me' } } }) }))
vi.mock('@/platform/feedback', () => ({
  confirm: async ({ title }: { title: string }) => {
    state.asked.push(title)
    return state.answer
  },
}))
vi.mock('../../internal/icons', () => ({ nodeIcon: () => '', nodeIconTint: () => '' }))
vi.mock('../../internal/locations', () => ({
  useLocationTitle: () => () => '',
  useRoots: () => () => null,
}))
vi.mock('./useShare', () => ({
  useShare: () => ({
    node: { value: state.node },
    sections: { value: state.public ? { public: state.public } : null },
    loadError: { value: null },
    load: () => {},
    changed: { value: false },
  }),
}))
const picks = ref(0)
vi.mock('./ShareBody.vue', async () => {
  const { defineComponent: define, watchEffect } = await import('vue')
  return {
    default: define({
      props: { picked: Number, allowPublicLinks: Boolean },
      emits: ['update:picked'],
      setup: (props, { emit }) => {
        watchEffect(() => emit('update:picked', picks.value))
        return () => (props.allowPublicLinks ? null : 'Public links are turned off')
      },
    }),
  }
})

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  document.body.innerHTML = ''
  state.asked = []
  state.answer = true
  state.allowPublicLinks = true
  state.node = null
  state.public = null
  picks.value = 0
})

async function mountDialog() {
  const open = ref(true)
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(
    defineComponent({
      setup: () => () =>
        h(ShareDialog, {
          node: 'node',
          open: open.value,
          'onUpdate:open': (next: boolean) => (open.value = next),
        }),
    }),
  )
  app.mount(host)
  unmount = () => app.unmount()
  await nextTick()
  return { host, open }
}

async function tryToClose(count: number) {
  picks.value = count
  const { host, open } = await mountDialog()
  host.querySelector<HTMLElement>('[aria-label="Close"]')!.click()
  await nextTick()
  await nextTick()
  return open.value
}

describe('closing the share dialog', () => {
  it('closes right away with nobody picked', async () => {
    expect(await tryToClose(0)).toBe(false)
    expect(state.asked).toEqual([])
  })

  it('asks before discarding people picked, and closes on Discard', async () => {
    expect(await tryToClose(3)).toBe(false)
    expect(state.asked).toEqual(['Discard 3 people?'])
  })

  it('stays open when the person keeps them', async () => {
    state.answer = false
    expect(await tryToClose(1)).toBe(true)
    expect(state.asked).toEqual(['Discard 1 person?'])
  })
})

describe('a public item while public links are off', () => {
  it('says the link opens only for people with access, and tells the body links are off', async () => {
    state.node = { name: 'node', title: 'Plan', kind: 'file' }
    state.public = { state: 'local' }
    expect((await mountDialog()).host.textContent).toContain('Opens for anyone on the web')
    unmount?.()

    state.allowPublicLinks = false
    const { host } = await mountDialog()
    expect(host.textContent).toContain('Opens for people with access')
    expect(host.textContent).not.toContain('Opens for anyone on the web')
    expect(host.textContent).toContain('Public links are turned off')
  })
})
