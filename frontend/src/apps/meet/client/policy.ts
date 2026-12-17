import type { OwnerRegistration } from '@/platform/server-state'
import type { Operation } from '@/platform/transport'

const roomLists = ['my_rooms', 'default_invite_room'] as const

const effects = {
  update_settings: {
    invalidates: [
      'room_document',
      'room_access',
      'room_preview',
      'get_waiting_room_details',
      'my_rooms',
    ],
  },
  enable_e2ee: {
    invalidates: ['room_document', 'room_access', 'room_preview', 'get_waiting_room_details'],
  },
  promote_to_cohost: {
    invalidates: ['room_document', 'room_access', 'room_preview', 'get_waiting_room_details'],
  },
  ban_guest: {
    invalidates: ['room_document', 'room_access', 'room_preview', 'get_waiting_room_details'],
  },
  reject_join_request: {
    invalidates: ['room_document', 'room_access', 'room_preview', 'get_waiting_room_details'],
  },
  approve_all_join_requests: {
    invalidates: ['room_document', 'room_access', 'room_preview', 'get_waiting_room_details'],
  },
  approve_join_request: {
    invalidates: ['room_document', 'room_access', 'room_preview', 'get_waiting_room_details'],
  },
  rooms_post: {
    invalidates: ['room_search', 'room_link_availability', ...roomLists],
  },
  scheduled_meetings_post: {
    invalidates: [
      ...roomLists,
      'calendar.events_get',
      'calendar.get_calendar_events',
      'calendar.get_calendar_events_with_shared',
      'calendar.get_calendar_event_density_with_shared',
      'calendar.search_calendar_events_with_shared',
    ],
  },
  room_connection: 'none',
  media_route: 'none',
  media_enter: 'none',
  media_renew: 'none',
  media_status: 'none',
  media_leave: 'none',
  media_control: 'none',
  chat_history: 'none',
  chat_send: 'none',
  chat_edit: 'none',
  chat_react: 'none',
  chat_pin: 'none',
  activity_react: 'none',
  activity_hand: 'none',
  activity_create_poll: 'none',
  activity_vote: 'none',
  room_join: { invalidates: ['room_access', 'room_preview'] },
  guest_room_join: { invalidates: ['room_access', 'room_preview'] },
  guest_room_connection: 'none',
  guest_room_token: 'none',
  room_token: 'none',
  e2ee_device: 'none',
  content_share_start: { invalidates: ['drive.node_grants'] },
  content_share_start_new: { invalidates: ['drive.node_grants', 'drive.view_list'] },
  content_share_role: { invalidates: ['drive.node_grants'] },
  content_share_stop: { invalidates: ['drive.node_grants'] },
  content_share_keep_alive: 'none',
  content_share_current: 'none',
  recording_start: { invalidates: ['recording_state', 'recording_preflight'] },
  recording_stop: { invalidates: ['recording_state', 'recording_preflight'] },
  calendar_meeting: {
    invalidates: [
      ...roomLists,
      'calendar.events_get',
      'calendar.get_calendar_events',
      'calendar.get_calendar_events_with_shared',
      'calendar.get_calendar_event_density_with_shared',
      'calendar.search_calendar_events_with_shared',
    ],
  },
  room_link: { invalidates: roomLists },
  set_default_invite_room: { invalidates: ['default_invite_room'] },
} as const

export const registration: OwnerRegistration = {
  policy<I, O>(reference: Operation<I, O>) {
    if (reference.kind === 'query')
      return { persistCache: reference.id === 'my_rooms' || reference.id === 'recording_list' }
    const entry = Object.entries(effects).find(([id]) => id === reference.id)
    const effect = entry?.[1]
    if (!effect) throw new TypeError(`Missing Meet effects: ${reference.id}`)
    return { effects: effect }
  },
}
