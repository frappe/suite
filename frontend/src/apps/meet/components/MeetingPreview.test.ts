// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'

import { loadMeetingMediaRoute, type PreviewParticipant } from '../media/route'
import MeetingPreview from './MeetingPreview.vue'

const mockMutation = vi.fn()
const mockPresence = vi.fn(() => ({
  participants: ref([]),
  isCurrentUserPresent: ref(false),
  error: ref(null),
  hasFetchedParticipants: ref(false),
}))

vi.mock('@/api', () => ({
  api: { meet: { guests: { join: {} }, media: { route: {} } } },
  client: { mutation: (...args: unknown[]) => mockMutation(...args) },
  useMutation: () => ({ isPending: false, run: vi.fn() }),
}))
vi.mock('@/platform/session', () => ({
  useSession: () => ({ status: ref('authenticated'), user: ref({ id: 'me@x' }) }),
}))
vi.mock('../composables/useMeetingPreviewPresence', () => ({
  useMeetingPreviewPresence: (...args: unknown[]) => mockPresence(...args),
}))
vi.mock('./ParticipantTile.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./PreviewToolbar.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./MeetAvatar.vue', () => ({ default: { props: ['label'], template: '<span />' } }))

async function renderPreview(previewParticipants: PreviewParticipant[]) {
  const root = document.createElement('div')
  const app = createApp(MeetingPreview, { meetingId: 'r1', admission: 'page', previewParticipants })
  app.mount(root)
  await nextTick()
  const text = root.textContent ?? ''
  app.unmount()
  return text
}

describe('MeetingPreview external presence', () => {
  it('renders active attendees and empty room state without SFU presence', async () => {
    const active = await renderPreview([
      { user_id: 'a@x', subject: 'a', full_name: 'Alice', avatar_url: '/a.png' },
      { user_id: 'b@x', subject: 'b', full_name: 'Bob' },
    ])
    expect(mockPresence).toHaveBeenLastCalledWith('r1', false)
    expect(active).toContain('Alice')
    expect(active).toContain('Bob')
    expect(active).toContain('Join meeting')
    expect(await renderPreview([])).toContain("You'll be the first to join this meeting")
    const own = await renderPreview([{ user_id: 'me@x', subject: 'me', full_name: 'Me' }])
    expect(own).toContain("You're in this meeting on another device")
    expect(own).not.toContain("You'll be the first")
  })

  it('parses participants from media.route response', async () => {
    mockMutation.mockResolvedValueOnce({
      backend: 'alternate',
      call: 'c1',
      end_to_end_encrypted: false,
      e2ee_pending: false,
      transport: 'direct-or-relay',
      recording: false,
      transcription: false,
      captions: false,
      participants: [
        { user_id: 'a@x', subject: 'a', full_name: 'Alice', avatar_url: '/a.png', is_guest: false },
      ],
    })
    const loaded = await loadMeetingMediaRoute('r1', new AbortController().signal)
    expect(loaded.backend === 'alternate' && loaded.participants).toEqual([
      { user_id: 'a@x', subject: 'a', full_name: 'Alice', avatar_url: '/a.png', is_guest: false },
    ])
  })
})
