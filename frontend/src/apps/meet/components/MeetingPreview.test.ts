// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, ref } from 'vue'

import { loadMeetingMediaRoute } from '../media/route'
import type { ParticipantPreview } from '../types'
import MeetingPreview from './MeetingPreview.vue'

const mockMutation = vi.fn()

vi.mock('@/api', () => ({
  api: { meet: { guests: { join: {} }, media: { route: {} } } },
  client: { mutation: (...args: unknown[]) => mockMutation(...args) },
  useMutation: () => ({ isPending: false, run: vi.fn() }),
}))
vi.mock('@/platform/session', () => ({
  useSession: () => ({ status: ref('authenticated'), user: ref({ id: 'me@x' }) }),
}))
vi.mock('./ParticipantTile.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./PreviewToolbar.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./MeetAvatar.vue', () => ({ default: { props: ['label'], template: '<span />' } }))

async function renderPreview(previewParticipants: ParticipantPreview[]) {
  const root = document.createElement('div')
  const app = createApp(MeetingPreview, { meetingId: 'r1', previewParticipants })
  app.mount(root)
  await nextTick()
  const text = root.textContent ?? ''
  app.unmount()
  return text
}

describe('MeetingPreview', () => {
  it('renders active attendees and empty room state', async () => {
    const active = await renderPreview([
      { user_id: 'a@x', subject: 'a', full_name: 'Alice', avatar_url: '/a.png' },
      { user_id: 'b@x', subject: 'b', full_name: 'Bob' },
    ])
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
    expect('participants' in loaded && loaded.participants).toEqual([
      { user_id: 'a@x', full_name: 'Alice', avatar_url: '/a.png', is_guest: false },
    ])
  })
})
