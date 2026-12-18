import { fromPartial } from '@total-typescript/shoehorn'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive, type App } from 'vue'

import CalendarInviteBanner from '@/apps/mail/components/CalendarInviteBanner.vue'
import type { Attachment } from '@/apps/mail/types'
import { translate } from '@/platform/translation'

const details = reactive<{ data: unknown }>({ data: null })

vi.mock('@/api', () => ({
  api: { calendar: { invites: { get: {}, add: {}, respond: {} } } },
  useQuery: () => details,
  useMutation: () => ({ run: vi.fn(), isPending: false }),
}))
vi.mock('frappe-ui', async (original) => ({
  ...(await original()),
  Button: defineComponent({
    props: { label: { type: String, default: '' } },
    setup: (props) => () => h('button', props.label),
  }),
  TabButtons: defineComponent(
    (props: { options: { label: string }[] }) => () =>
      h(
        'div',
        props.options.map((option) => h('button', option.label)),
      ),
    { props: ['options'] },
  ),
}))
vi.mock(import('vue-router'), async (importOriginal) => ({
  ...(await importOriginal()),
  useRouter: () => fromPartial({ push: vi.fn() }),
}))
vi.mock('@/apps/mail/composables/useUpcomingEvents', () => ({
  useUpcomingEvents: () => ({ selectedEvent: { value: null }, openEvent: vi.fn() }),
}))

const apps: App[] = []
afterEach(() => apps.splice(0).forEach((app) => app.unmount()))

const mount = async (invite: { exists: boolean; participant: object | null }) => {
  details.data = {
    uid: 'event@example.com',
    method: 'request',
    event: { id: invite.exists ? 'e1' : '', title: 'Discovery call', locations: [] },
    ...invite,
  }
  const root = document.createElement('div')
  const app = createApp({
    render: () =>
      h(CalendarInviteBanner, {
        attachment: fromPartial<Attachment>({ blob_id: 'blob', filename: 'invite.ics' }),
        account: 'account',
      }),
  })
  app.config.globalProperties.__ = translate
  app.mount(root)
  apps.push(app)
  await nextTick()
  const actions = root.firstElementChild?.lastElementChild
  return [...(actions?.querySelectorAll('button') ?? [])].map((button) => button.textContent)
}

const guest = { uid: 'p1', email: 'guest@example.com', status: 'NEEDS-ACTION' }

describe('the actions on a calendar invite in a mail', () => {
  it('offers a guest only to add an event not yet on their calendar', async () => {
    expect(await mount({ exists: false, participant: guest })).toEqual(['Add to Calendar'])
  })

  it('offers anyone else to add an event not yet on their calendar', async () => {
    expect(await mount({ exists: false, participant: null })).toEqual(['Add to Calendar'])
  })

  it('lets a guest answer once the event is on their calendar', async () => {
    expect(await mount({ exists: true, participant: guest })).toEqual(['Yes', 'Maybe', 'No'])
  })

  it('lets anyone else open the event once it is on their calendar', async () => {
    expect(await mount({ exists: true, participant: null })).toEqual(['View in Calendar'])
  })
})
