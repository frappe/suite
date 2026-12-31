// Generated from src/apps/meet/client/contract.json. Do not edit.
import { operationsOf } from '@/platform/transport/operations'

const { query, page, mutation } = operationsOf(
  'meet',
  '/api/suite/meet/',
  () => import('./validators'),
)

export type Attendee = { email: string; name?: string }

export type Room = { code: string; url: string }

export type RecordingSummary = {
  name: string
  meet_room: string
  room_title: string | null
  started_at: string | null
  artifact: string
  artifact_duration: number | null
  status: 'Ready' | 'Partial'
}

export type ContentShare = {
  name: string
  version: number
  sharer: string
  sharer_name: string
  node: string
  content_doctype: string
  title: string
  role: 'view' | 'edit'
  granted: boolean
  token?: string | null
}

export type InviteRoom = { room: string; title: string | null; meeting_url: string }

export type MyRoom = {
  name: string
  title: string | null
  meeting_type: 'open' | 'restricted'
  owner: string
  modified: string
  url: string
}

export type RoomSummary = { name: string; title: string | null }

export type Message = {
  messageId: string
  fromName: string
  message: string
  fromUser: string
  timestamp: string
  edited?: boolean
  replyTo?: Quote
  roomId?: string
  clientId?: string
}

export type PinnedMessage = {
  messageId: string
  fromName: string
  message: string
  fromUser: string
  timestamp: string
  edited?: boolean
  replyTo?: Quote
}

export type PollOption = { id: string; text: string; votes: number }

export type PollSnapshot = {
  pollId: string
  createdBy: string
  createdByName: string
  question: string
  options: Array<PollOption>
  isActive: boolean
  createdAt: string
  hasVoted: boolean
}

export type Quote = { messageId: string; fromName: string; message: string }

export type Reaction = { emoji: string; userIds: Array<string> }

export type ReactionUpdate = { messageId: string; reactions: Array<Reaction> }

export type KeyEpoch = {
  epoch: number
  commit: string | null
  joined: Array<number>
  welcome?: string
}

export type KeyMember = {
  participant: string
  sender_id: number
  key_package: string
  keyed: boolean
}

export type RoomUser = { user: string }

export type WaitingUser = {
  user_id: string
  full_name: string
  user_name: string
  user_image: string | null
  is_guest: boolean
}

export type RoomsPostInput = { type: 'open' | 'restricted'; title?: string; link?: string }

export type RoomsPostOutput = { code: string; url: string }

export type RoomLinkAvailabilityInput = { link: string }

export type RoomLinkAvailabilityOutput = { status: 'available' | 'invalid' | 'reserved' | 'taken' }

export type ScheduledMeetingsPostInput = {
  title: string
  start: string
  end: string
  attendees: Array<Attendee>
}

export type ScheduledMeetingsPostOutput = { meeting: Room; calendar_event_id: string }

export type RoomPreviewInput = { meeting_id: string }

export type RoomPreviewOutput = { title: string }

export type CalendarMeetingInput = {
  account: string
  user?: string
  organizer?: string
  calendar_ids?: Array<string>
  status?: string
  draft?: boolean
  title?: string
  start?: string
  duration?: string
  time_zone?: string
  recurrence_rule?: { [key: string]: unknown }
  show_without_time?: boolean
  participants?: Array<{ [key: string]: unknown }>
  description?: string
  locations?: Array<{ [key: string]: unknown }>
  alerts?: Array<{ [key: string]: unknown }>
  free_busy_status?: string
  privacy?: string
  use_default_alerts?: boolean
  send_scheduling_messages?: boolean
  meeting_type?: string
}

export type CalendarMeetingOutput = { meeting_id: string; meeting_url: string; event_id: string }

export type RoomLinkInput = { account: string; title?: string; meeting_type?: string }

export type RoomLinkOutput = { meeting_id: string; meeting_url: string }

export type RecordingListInput = Record<string, never>

export type RecordingListOutput = Array<RecordingSummary>

export type ContentShareStartInput = {
  meeting_id: string
  node: string
  role: 'view' | 'edit'
  replace?: boolean
}

export type ContentShareStartOutput = {
  name: string
  version: number
  sharer: string
  sharer_name: string
  node: string
  content_doctype: string
  title: string
  role: 'view' | 'edit'
  granted: boolean
  token?: string | null
}

export type ContentShareStartNewInput = {
  meeting_id: string
  content_doctype: 'Writer Document' | 'Sheet' | 'Presentation' | 'Drawing'
  role: 'view' | 'edit'
  replace?: boolean
}

export type ContentShareStartNewOutput = {
  name: string
  version: number
  sharer: string
  sharer_name: string
  node: string
  content_doctype: string
  title: string
  role: 'view' | 'edit'
  granted: boolean
  token?: string | null
}

export type ContentShareRoleInput = { meeting_id: string; share: string; role: 'view' | 'edit' }

export type ContentShareRoleOutput = {
  name: string
  version: number
  sharer: string
  sharer_name: string
  node: string
  content_doctype: string
  title: string
  role: 'view' | 'edit'
  granted: boolean
  token?: string | null
}

export type ContentShareStopInput = { meeting_id: string; share: string }

export type ContentShareStopOutput = null

export type ContentShareKeepAliveInput = { meeting_id: string; share: string }

export type ContentShareKeepAliveOutput = boolean

export type ContentShareCurrentInput = {
  meeting_id: string
  guest_id?: string
  guest_session_token?: string
}

export type ContentShareCurrentOutput = ContentShare | null

export type DefaultInviteRoomInput = Record<string, never>

export type DefaultInviteRoomOutput = {
  room: string | null
  meeting_url: string | null
  rooms: Array<InviteRoom>
}

export type SetDefaultInviteRoomInput = { room: string | null }

export type SetDefaultInviteRoomOutput = null

export type MyRoomsInput = Record<string, never>

export type MyRoomsOutput = Array<MyRoom>

export type RoomSearchInput = { q: string }

export type RoomSearchOutput = Array<RoomSummary>

export type MediaRouteInput = { meeting_id: string }

export type MediaRouteOutput = { [key: string]: unknown }

export type MediaEnterInput = {
  meeting_id: string
  connection_id: string
  call_id?: string | null
  guest_id?: string
  guest_session_token?: string
  guest_name?: string
  switch_from?: string
  action?: string
  target?: string
}

export type MediaEnterOutput = { [key: string]: unknown }

export type MediaRenewInput = {
  meeting_id: string
  connection_id: string
  call_id?: string | null
  guest_id?: string
  guest_session_token?: string
  guest_name?: string
  switch_from?: string
  action?: string
  target?: string
}

export type MediaRenewOutput = { [key: string]: unknown }

export type MediaStatusInput = {
  meeting_id: string
  connection_id: string
  call_id?: string | null
  guest_id?: string
  guest_session_token?: string
  guest_name?: string
  switch_from?: string
  action?: string
  target?: string
}

export type MediaStatusOutput = { [key: string]: unknown }

export type MediaLeaveInput = {
  meeting_id: string
  connection_id: string
  call_id?: string | null
  guest_id?: string
  guest_session_token?: string
  guest_name?: string
  switch_from?: string
  action?: string
  target?: string
}

export type MediaLeaveOutput = { [key: string]: unknown }

export type MediaControlInput = {
  meeting_id: string
  connection_id: string
  call_id?: string | null
  guest_id?: string
  guest_session_token?: string
  guest_name?: string
  switch_from?: string
  action?: string
  target?: string
}

export type MediaControlOutput = { [key: string]: unknown }

export type ChatHistoryInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
}

export type ChatHistoryOutput = {
  messages: Array<Message>
  reactions: Array<ReactionUpdate>
  pinnedId: string | null
  pinnedRetained: boolean
  hostOnlyChat: boolean
  pinned: PinnedMessage | null
  channel: string
  revision: number
  hands: { [key: string]: string }
  polls: Array<PollSnapshot>
}

export type ChatSendInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  message: string
  reply_to_id?: string
  client_id?: string
}

export type ChatSendOutput = { messageId: string; timestamp: string; success: boolean }

export type ChatEditInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  message_id: string
  message: string
}

export type ChatEditOutput = { ok: boolean }

export type ChatReactInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  message_id: string
  emoji: string
  active: boolean
}

export type ChatReactOutput = { ok: boolean }

export type ChatPinInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  message_id: string
  action: 'pin' | 'unpin'
}

export type ChatPinOutput = { ok: boolean }

export type ActivityReactInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  emoji: string
}

export type ActivityReactOutput = { ok: boolean }

export type ActivityHandInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  raised: boolean
  target?: string
}

export type ActivityHandOutput = { ok: boolean }

export type ActivityCreatePollInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  question: string
  options: Array<string>
}

export type ActivityCreatePollOutput = {
  pollId: string
  createdBy: string
  createdByName: string
  question: string
  options: Array<PollOption>
  isActive: boolean
  createdAt: string
}

export type ActivityVoteInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  poll_id: string
  option_id: string
}

export type ActivityVoteOutput = { ok: boolean }

export type KeysOfferInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  sender_id: number
  key_package: string
}

export type KeysOfferOutput = { accepted: boolean }

export type KeysCommitInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  epoch: number
  joined: Array<number>
  commit?: string
  welcome?: string
}

export type KeysCommitOutput = { accepted: boolean }

export type KeysChangesInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  after: number
}

export type KeysChangesOutput = {
  revision: number
  epoch: number
  epochs: Array<KeyEpoch>
  members: Array<KeyMember>
}

export type RoomDocumentInput = { name: string }

export type RoomDocumentOutput = {
  name: string
  owner: string
  title: string | null
  co_hosts: Array<RoomUser>
  allow_guest: boolean | (0 | 1)
  meeting_type: 'open' | 'restricted'
  host_only_chat: boolean | (0 | 1)
  e2ee_enabled: boolean | (0 | 1)
}

export type ApproveJoinRequestInput = { user_id: string; name: string }

export type ApproveJoinRequestOutput = { meeting_id: string; message: string; user_id?: string }

export type ApproveAllJoinRequestsInput = { name: string }

export type ApproveAllJoinRequestsOutput = { meeting_id: string; message: string; user_id?: string }

export type RejectJoinRequestInput = { user_id: string; name: string }

export type RejectJoinRequestOutput = { meeting_id: string; message: string; user_id?: string }

export type GetWaitingRoomDetailsInput = { name: string }

export type GetWaitingRoomDetailsOutput = { meeting_id: string; waiting_users: Array<WaitingUser> }

export type BanGuestInput = { guest_id: string; name: string }

export type BanGuestOutput = { meeting_id: string; guest_id: string; status: 'banned' }

export type PromoteToCohostInput = { user_id: string; name: string }

export type PromoteToCohostOutput = { meeting_id: string; message: string; user_id?: string }

export type EnableE2eeInput = { name: string }

export type EnableE2eeOutput = boolean

export type UpdateSettingsInput = {
  allow_guest?: boolean | (0 | 1)
  meeting_type?: 'open' | 'restricted'
  host_only_chat?: boolean | (0 | 1)
  name: string
}

export type UpdateSettingsOutput = {
  allow_guest?: boolean
  meeting_type?: 'open' | 'restricted'
  host_only_chat?: boolean
}

export const api = {
  rooms: {
    create: mutation<RoomsPostInput, RoomsPostOutput, 'BadRequest' | 'LinkError'>(
      'rooms_post',
      'rooms.create',
      'POST',
      'rooms',
    ),
    linkAvailability: query<
      RoomLinkAvailabilityInput,
      RoomLinkAvailabilityOutput,
      'RateLimitExceededError'
    >('room_link_availability', 'rooms.linkAvailability', 'GET', 'rooms/link-availability'),
    preview: query<RoomPreviewInput, RoomPreviewOutput>(
      'room_preview',
      'rooms.preview',
      'GET',
      'rooms/preview',
    ),
    createLink: mutation<RoomLinkInput, RoomLinkOutput>(
      'room_link',
      'rooms.createLink',
      'POST',
      'room-links',
    ),
    defaultInvite: query<DefaultInviteRoomInput, DefaultInviteRoomOutput>(
      'default_invite_room',
      'rooms.defaultInvite',
      'GET',
      'rooms/default-invite',
    ),
    setDefaultInvite: mutation<
      SetDefaultInviteRoomInput,
      SetDefaultInviteRoomOutput,
      'PermissionError'
    >('set_default_invite_room', 'rooms.setDefaultInvite', 'POST', 'rooms/default-invite', {
      empty: true,
    }),
    mine: query<MyRoomsInput, MyRoomsOutput>('my_rooms', 'rooms.mine', 'GET', 'rooms/mine'),
    search: query<RoomSearchInput, RoomSearchOutput>(
      'room_search',
      'rooms.search',
      'GET',
      'rooms/search',
    ),
    get: query<RoomDocumentInput, RoomDocumentOutput>(
      'room_document',
      'rooms.get',
      'GET',
      '/api/v2/document/Meet Room/{name}',
    ),
    approve: mutation<ApproveJoinRequestInput, ApproveJoinRequestOutput>(
      'approve_join_request',
      'rooms.approve',
      'POST',
      '/api/v2/document/Meet Room/{name}/method/approve_join_request',
    ),
    approveAll: mutation<ApproveAllJoinRequestsInput, ApproveAllJoinRequestsOutput>(
      'approve_all_join_requests',
      'rooms.approveAll',
      'POST',
      '/api/v2/document/Meet Room/{name}/method/approve_all_join_requests',
    ),
    reject: mutation<RejectJoinRequestInput, RejectJoinRequestOutput>(
      'reject_join_request',
      'rooms.reject',
      'POST',
      '/api/v2/document/Meet Room/{name}/method/reject_join_request',
    ),
    waiting: query<GetWaitingRoomDetailsInput, GetWaitingRoomDetailsOutput>(
      'get_waiting_room_details',
      'rooms.waiting',
      'POST',
      '/api/v2/document/Meet Room/{name}/method/get_waiting_room_details',
    ),
    banGuest: mutation<BanGuestInput, BanGuestOutput>(
      'ban_guest',
      'rooms.banGuest',
      'POST',
      '/api/v2/document/Meet Room/{name}/method/ban_guest',
    ),
    promote: mutation<PromoteToCohostInput, PromoteToCohostOutput>(
      'promote_to_cohost',
      'rooms.promote',
      'POST',
      '/api/v2/document/Meet Room/{name}/method/promote_to_cohost',
    ),
    enableEncryption: mutation<EnableE2eeInput, EnableE2eeOutput>(
      'enable_e2ee',
      'rooms.enableEncryption',
      'POST',
      '/api/v2/document/Meet Room/{name}/method/enable_e2ee',
    ),
    updateSettings: mutation<UpdateSettingsInput, UpdateSettingsOutput>(
      'update_settings',
      'rooms.updateSettings',
      'POST',
      '/api/v2/document/Meet Room/{name}/method/update_settings',
    ),
  },
  meetings: {
    schedule: mutation<ScheduledMeetingsPostInput, ScheduledMeetingsPostOutput, 'BadRequest'>(
      'scheduled_meetings_post',
      'meetings.schedule',
      'POST',
      'scheduled-meetings',
    ),
    createCalendar: mutation<CalendarMeetingInput, CalendarMeetingOutput>(
      'calendar_meeting',
      'meetings.createCalendar',
      'POST',
      'calendar-meetings',
    ),
  },
  recordings: {
    list: query<RecordingListInput, RecordingListOutput>(
      'recording_list',
      'recordings.list',
      'GET',
      'recordings',
    ),
  },
  contentShares: {
    start: mutation<
      ContentShareStartInput,
      ContentShareStartOutput,
      'ContentShareActive' | 'PermissionError' | 'DoesNotExistError'
    >('content_share_start', 'contentShares.start', 'POST', 'content-shares'),
    startNew: mutation<
      ContentShareStartNewInput,
      ContentShareStartNewOutput,
      'ContentShareActive' | 'PermissionError' | 'DoesNotExistError'
    >('content_share_start_new', 'contentShares.startNew', 'POST', 'content-shares/new'),
    setRole: mutation<
      ContentShareRoleInput,
      ContentShareRoleOutput,
      'LinkStuck' | 'PermissionError' | 'DoesNotExistError'
    >('content_share_role', 'contentShares.setRole', 'POST', 'content-shares/role'),
    stop: mutation<
      ContentShareStopInput,
      ContentShareStopOutput,
      'PermissionError' | 'DoesNotExistError'
    >('content_share_stop', 'contentShares.stop', 'POST', 'content-shares/stop', { empty: true }),
    keepAlive: mutation<ContentShareKeepAliveInput, ContentShareKeepAliveOutput>(
      'content_share_keep_alive',
      'contentShares.keepAlive',
      'POST',
      'content-shares/keep-alive',
    ),
    current: mutation<ContentShareCurrentInput, ContentShareCurrentOutput, 'PermissionError'>(
      'content_share_current',
      'contentShares.current',
      'POST',
      'content-shares/current',
    ),
  },
  media: {
    route: mutation<MediaRouteInput, MediaRouteOutput>(
      'media_route',
      'media.route',
      'POST',
      '/api/v2/method/suite.meet.api.media.route',
    ),
    enter: mutation<MediaEnterInput, MediaEnterOutput>(
      'media_enter',
      'media.enter',
      'POST',
      '/api/v2/method/suite.meet.api.media.enter',
    ),
    renew: mutation<MediaRenewInput, MediaRenewOutput>(
      'media_renew',
      'media.renew',
      'POST',
      '/api/v2/method/suite.meet.api.media.renew',
    ),
    status: mutation<MediaStatusInput, MediaStatusOutput>(
      'media_status',
      'media.status',
      'POST',
      '/api/v2/method/suite.meet.api.media.status',
    ),
    leave: mutation<MediaLeaveInput, MediaLeaveOutput>(
      'media_leave',
      'media.leave',
      'POST',
      '/api/v2/method/suite.meet.api.media.leave',
    ),
    control: mutation<MediaControlInput, MediaControlOutput>(
      'media_control',
      'media.control',
      'POST',
      '/api/v2/method/suite.meet.api.media.control',
    ),
  },
  chat: {
    history: mutation<ChatHistoryInput, ChatHistoryOutput>(
      'chat_history',
      'chat.history',
      'POST',
      '/api/v2/method/suite.meet.api.chat.history',
    ),
    send: mutation<ChatSendInput, ChatSendOutput>(
      'chat_send',
      'chat.send',
      'POST',
      '/api/v2/method/suite.meet.api.chat.send',
    ),
    edit: mutation<ChatEditInput, ChatEditOutput>(
      'chat_edit',
      'chat.edit',
      'POST',
      '/api/v2/method/suite.meet.api.chat.edit',
    ),
    react: mutation<ChatReactInput, ChatReactOutput>(
      'chat_react',
      'chat.react',
      'POST',
      '/api/v2/method/suite.meet.api.chat.react',
    ),
    pin: mutation<ChatPinInput, ChatPinOutput>(
      'chat_pin',
      'chat.pin',
      'POST',
      '/api/v2/method/suite.meet.api.chat.pin',
    ),
  },
  activity: {
    react: mutation<ActivityReactInput, ActivityReactOutput>(
      'activity_react',
      'activity.react',
      'POST',
      '/api/v2/method/suite.meet.api.activity.react',
    ),
    hand: mutation<ActivityHandInput, ActivityHandOutput>(
      'activity_hand',
      'activity.hand',
      'POST',
      '/api/v2/method/suite.meet.api.activity.hand',
    ),
    create_poll: mutation<ActivityCreatePollInput, ActivityCreatePollOutput>(
      'activity_create_poll',
      'activity.create_poll',
      'POST',
      '/api/v2/method/suite.meet.api.activity.create_poll',
    ),
    vote: mutation<ActivityVoteInput, ActivityVoteOutput>(
      'activity_vote',
      'activity.vote',
      'POST',
      '/api/v2/method/suite.meet.api.activity.vote',
    ),
  },
  keys: {
    offer: mutation<KeysOfferInput, KeysOfferOutput>(
      'keys_offer',
      'keys.offer',
      'POST',
      '/api/v2/method/suite.meet.api.keys.offer',
    ),
    commit: mutation<KeysCommitInput, KeysCommitOutput>(
      'keys_commit',
      'keys.commit',
      'POST',
      '/api/v2/method/suite.meet.api.keys.commit',
    ),
    changes: mutation<KeysChangesInput, KeysChangesOutput>(
      'keys_changes',
      'keys.changes',
      'POST',
      '/api/v2/method/suite.meet.api.keys.changes',
    ),
  },
} as const
