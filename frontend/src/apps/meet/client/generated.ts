// Generated from src/apps/meet/client/contract.json. Do not edit.
import type { MutationRef, PageRef, QueryRef } from '@/platform/transport'

export type RoomsPostInput = { type: 'open' | 'restricted'; title?: string; link?: string }

export type RoomsPostOutput = { code: string; url: string }

export type RoomsPostError = 'BadRequest' | 'LinkError'

const operationRoomsPost: MutationRef<RoomsPostInput, RoomsPostOutput, RoomsPostError> = {
  id: 'rooms_post',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.create',
  method: 'POST',
  path: 'rooms',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest', 'LinkError'],
  loadValidators: async () => (await import('./validators')).operationRoomsPost,
}

export type RoomLinkAvailabilityInput = { link: string }

export type RoomLinkAvailabilityOutput = { status: 'available' | 'invalid' | 'reserved' | 'taken' }

export type RoomLinkAvailabilityError = 'RateLimitExceededError'

const operationRoomLinkAvailability: QueryRef<
  RoomLinkAvailabilityInput,
  RoomLinkAvailabilityOutput,
  RoomLinkAvailabilityError
> = {
  id: 'room_link_availability',
  owner: 'meet',
  kind: 'query',
  publicName: 'rooms.linkAvailability',
  method: 'GET',
  path: 'rooms/link-availability',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['RateLimitExceededError'],
  loadValidators: async () => (await import('./validators')).operationRoomLinkAvailability,
}

export type ScheduledMeetingsPostInputAttendee = { email: string; name?: string }

export type ScheduledMeetingsPostOutputRoom = { code: string; url: string }

export type ScheduledMeetingsPostInput = {
  title: string
  start: string
  end: string
  attendees: Array<ScheduledMeetingsPostInputAttendee>
}

export type ScheduledMeetingsPostOutput = {
  meeting: ScheduledMeetingsPostOutputRoom
  calendar_event_id: string
}

export type ScheduledMeetingsPostError = 'BadRequest'

const operationScheduledMeetingsPost: MutationRef<
  ScheduledMeetingsPostInput,
  ScheduledMeetingsPostOutput,
  ScheduledMeetingsPostError
> = {
  id: 'scheduled_meetings_post',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'meetings.schedule',
  method: 'POST',
  path: 'scheduled-meetings',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['BadRequest'],
  loadValidators: async () => (await import('./validators')).operationScheduledMeetingsPost,
}

export type RoomPreviewInput = { meeting_id: string }

export type RoomPreviewOutput = { title: string }

export type RoomPreviewError = never

const operationRoomPreview: QueryRef<RoomPreviewInput, RoomPreviewOutput, RoomPreviewError> = {
  id: 'room_preview',
  owner: 'meet',
  kind: 'query',
  publicName: 'rooms.preview',
  method: 'GET',
  path: 'rooms/preview',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRoomPreview,
}

export type RoomAccessInput = { meeting_id: string }

export type RoomAccessOutput = { allow_guest: boolean; host_only_chat?: boolean }

export type RoomAccessError = never

const operationRoomAccess: QueryRef<RoomAccessInput, RoomAccessOutput, RoomAccessError> = {
  id: 'room_access',
  owner: 'meet',
  kind: 'query',
  publicName: 'rooms.access',
  method: 'GET',
  path: 'rooms/access',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRoomAccess,
}

export type RoomConnectionInput = { meeting_id: string }

export type RoomConnectionOutput = { [key: string]: unknown }

export type RoomConnectionError = never

const operationRoomConnection: MutationRef<
  RoomConnectionInput,
  RoomConnectionOutput,
  RoomConnectionError
> = {
  id: 'room_connection',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.connect',
  method: 'POST',
  path: 'rooms/connections',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRoomConnection,
}

export type RoomPresenceTokenInput = { meeting_id: string }

export type RoomPresenceTokenOutput = {
  restricted_preview?: boolean
  auth_token?: string
  sfu_url?: string
  sfu_port?: number | null
  expires_in?: number
}

export type RoomPresenceTokenError = never

const operationRoomPresenceToken: QueryRef<
  RoomPresenceTokenInput,
  RoomPresenceTokenOutput,
  RoomPresenceTokenError
> = {
  id: 'room_presence_token',
  owner: 'meet',
  kind: 'query',
  publicName: 'rooms.presenceToken',
  method: 'GET',
  path: 'rooms/presence-tokens',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRoomPresenceToken,
}

export type RoomJoinInput = { meeting_id: string }

export type RoomJoinOutput = { [key: string]: unknown }

export type RoomJoinError = never

const operationRoomJoin: MutationRef<RoomJoinInput, RoomJoinOutput, RoomJoinError> = {
  id: 'room_join',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.join',
  method: 'POST',
  path: 'rooms/joins',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRoomJoin,
}

export type GuestRoomJoinInput = {
  meeting_id: string
  guest_name: string
  guest_id?: string
  guest_session_token?: string
}

export type GuestRoomJoinOutput = { [key: string]: unknown }

export type GuestRoomJoinError = never

const operationGuestRoomJoin: MutationRef<
  GuestRoomJoinInput,
  GuestRoomJoinOutput,
  GuestRoomJoinError
> = {
  id: 'guest_room_join',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'guests.join',
  method: 'POST',
  path: 'rooms/guest-joins',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationGuestRoomJoin,
}

export type GuestRoomConnectionInput = {
  meeting_id: string
  guest_id: string
  guest_session_token: string
}

export type GuestRoomConnectionOutput = { [key: string]: unknown }

export type GuestRoomConnectionError = never

const operationGuestRoomConnection: MutationRef<
  GuestRoomConnectionInput,
  GuestRoomConnectionOutput,
  GuestRoomConnectionError
> = {
  id: 'guest_room_connection',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'guests.connect',
  method: 'POST',
  path: 'rooms/guest-connections',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationGuestRoomConnection,
}

export type GuestRoomTokenInput = {
  meeting_id: string
  guest_id: string
  guest_session_token: string
}

export type GuestRoomTokenOutput = { [key: string]: unknown }

export type GuestRoomTokenError = never

const operationGuestRoomToken: MutationRef<
  GuestRoomTokenInput,
  GuestRoomTokenOutput,
  GuestRoomTokenError
> = {
  id: 'guest_room_token',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'guests.refreshToken',
  method: 'POST',
  path: 'rooms/guest-tokens',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationGuestRoomToken,
}

export type RoomTokenInput = { meeting_id: string }

export type RoomTokenOutput = { [key: string]: unknown }

export type RoomTokenError = never

const operationRoomToken: MutationRef<RoomTokenInput, RoomTokenOutput, RoomTokenError> = {
  id: 'room_token',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.refreshToken',
  method: 'POST',
  path: 'rooms/tokens',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRoomToken,
}

export type E2eeDeviceInput = { device_id: string; ed25519_public_key: string }

export type E2eeDeviceOutput = { [key: string]: unknown }

export type E2eeDeviceError = never

const operationE2eeDevice: MutationRef<E2eeDeviceInput, E2eeDeviceOutput, E2eeDeviceError> = {
  id: 'e2ee_device',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'devices.register',
  method: 'POST',
  path: 'e2ee-devices',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationE2eeDevice,
}

export type RecordingStateOutputRecordingState = {
  name: string
  status:
    | 'Pending'
    | 'Starting'
    | 'Recording'
    | 'Interrupted'
    | 'Stopping'
    | 'Processing'
    | 'Ready'
    | 'Partial'
    | 'Failed'
    | 'Cancelled'
    | 'Captured'
  state_revision: number
  started_at?: string | null
  capture_started_at?: string | null
  interruption_id?: string | null
  interrupted_at?: string | null
  interruption_deadline?: string | null
  video_enabled?: boolean
  transcription_enabled?: boolean
  transcription_language?: 'en' | null
  transcription_capture_state?: ('capturing' | 'complete' | 'partial' | 'failed') | null
  video_capture_state?: ('starting' | 'capturing' | 'complete' | 'failed') | null
}

export type RecordingStateInput = { meeting_id: string }

export type RecordingStateOutput = RecordingStateOutputRecordingState | null

export type RecordingStateError = never

const operationRecordingState: QueryRef<
  RecordingStateInput,
  RecordingStateOutput,
  RecordingStateError
> = {
  id: 'recording_state',
  owner: 'meet',
  kind: 'query',
  publicName: 'recordings.get',
  method: 'GET',
  path: 'recordings/state',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRecordingState,
}

export type RecordingPreflightInput = {
  meeting_id: string
  video_enabled?: boolean
  transcription_enabled?: boolean
  language?: 'en'
}

export type RecordingPreflightOutput = {
  eligible: boolean
  global_enabled: boolean
  transcription_available: boolean
  video_enabled: boolean
  transcription_enabled: boolean
  e2ee_conflict: boolean
  storage_available: boolean
  recorder_available: boolean
  estimated_seconds: number
  estimated_bytes: number
  free_bytes: number
  budget_bytes: number
  budget_seconds: number
  maximum_seconds: number
}

export type RecordingPreflightError = never

const operationRecordingPreflight: QueryRef<
  RecordingPreflightInput,
  RecordingPreflightOutput,
  RecordingPreflightError
> = {
  id: 'recording_preflight',
  owner: 'meet',
  kind: 'query',
  publicName: 'recordings.preflight',
  method: 'GET',
  path: 'recordings/preflight',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRecordingPreflight,
}

export type RecordingStartOutputRecordingCommand = {
  name: string
  status:
    | 'Pending'
    | 'Starting'
    | 'Recording'
    | 'Interrupted'
    | 'Stopping'
    | 'Processing'
    | 'Ready'
    | 'Partial'
    | 'Failed'
    | 'Cancelled'
    | 'Captured'
  grant_delivered?: boolean
  state_revision?: number
}

export type RecordingStartOutputRejectedRecording = { status: 'Rejected' }

export type RecordingStartInput = {
  meeting_id: string
  video_enabled?: boolean
  transcription_enabled?: boolean
  language?: 'en'
  request_id: string
}

export type RecordingStartOutput =
  RecordingStartOutputRecordingCommand | RecordingStartOutputRejectedRecording

export type RecordingStartError = never

const operationRecordingStart: MutationRef<
  RecordingStartInput,
  RecordingStartOutput,
  RecordingStartError
> = {
  id: 'recording_start',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'recordings.start',
  method: 'POST',
  path: 'recordings/starts',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRecordingStart,
}

export type RecordingStopOutputRecordingCommand = {
  name: string
  status:
    | 'Pending'
    | 'Starting'
    | 'Recording'
    | 'Interrupted'
    | 'Stopping'
    | 'Processing'
    | 'Ready'
    | 'Partial'
    | 'Failed'
    | 'Cancelled'
    | 'Captured'
  grant_delivered?: boolean
  state_revision?: number
}

export type RecordingStopInput = { meeting_id: string }

export type RecordingStopOutput = RecordingStopOutputRecordingCommand | null

export type RecordingStopError = never

const operationRecordingStop: MutationRef<
  RecordingStopInput,
  RecordingStopOutput,
  RecordingStopError
> = {
  id: 'recording_stop',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'recordings.stop',
  method: 'POST',
  path: 'recordings/stops',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRecordingStop,
}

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

export type CalendarMeetingError = never

const operationCalendarMeeting: MutationRef<
  CalendarMeetingInput,
  CalendarMeetingOutput,
  CalendarMeetingError
> = {
  id: 'calendar_meeting',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'meetings.createCalendar',
  method: 'POST',
  path: 'calendar-meetings',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationCalendarMeeting,
}

export type RoomLinkInput = { account: string; title?: string; meeting_type?: string }

export type RoomLinkOutput = { meeting_id: string; meeting_url: string }

export type RoomLinkError = never

const operationRoomLink: MutationRef<RoomLinkInput, RoomLinkOutput, RoomLinkError> = {
  id: 'room_link',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.createLink',
  method: 'POST',
  path: 'room-links',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRoomLink,
}

export type RecordingListOutputRecordingSummary = {
  name: string
  meet_room: string
  room_title: string | null
  started_at: string | null
  artifact: string
  artifact_duration: number | null
  status: 'Ready' | 'Partial'
}

export type RecordingListInput = Record<string, never>

export type RecordingListOutput = Array<RecordingListOutputRecordingSummary>

export type RecordingListError = never

const operationRecordingList: QueryRef<
  RecordingListInput,
  RecordingListOutput,
  RecordingListError
> = {
  id: 'recording_list',
  owner: 'meet',
  kind: 'query',
  publicName: 'recordings.list',
  method: 'GET',
  path: 'recordings',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRecordingList,
}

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

export type ContentShareStartError = 'ContentShareActive' | 'PermissionError' | 'DoesNotExistError'

const operationContentShareStart: MutationRef<
  ContentShareStartInput,
  ContentShareStartOutput,
  ContentShareStartError
> = {
  id: 'content_share_start',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'contentShares.start',
  method: 'POST',
  path: 'content-shares',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['ContentShareActive', 'PermissionError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).operationContentShareStart,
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

export type ContentShareStartNewError =
  'ContentShareActive' | 'PermissionError' | 'DoesNotExistError'

const operationContentShareStartNew: MutationRef<
  ContentShareStartNewInput,
  ContentShareStartNewOutput,
  ContentShareStartNewError
> = {
  id: 'content_share_start_new',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'contentShares.startNew',
  method: 'POST',
  path: 'content-shares/new',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['ContentShareActive', 'PermissionError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).operationContentShareStartNew,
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

export type ContentShareRoleError = 'LinkStuck' | 'PermissionError' | 'DoesNotExistError'

const operationContentShareRole: MutationRef<
  ContentShareRoleInput,
  ContentShareRoleOutput,
  ContentShareRoleError
> = {
  id: 'content_share_role',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'contentShares.setRole',
  method: 'POST',
  path: 'content-shares/role',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['LinkStuck', 'PermissionError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).operationContentShareRole,
}

export type ContentShareStopInput = { meeting_id: string; share: string }

export type ContentShareStopOutput = null

export type ContentShareStopError = 'PermissionError' | 'DoesNotExistError'

const operationContentShareStop: MutationRef<
  ContentShareStopInput,
  ContentShareStopOutput,
  ContentShareStopError
> = {
  id: 'content_share_stop',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'contentShares.stop',
  empty: true,
  method: 'POST',
  path: 'content-shares/stop',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError', 'DoesNotExistError'],
  loadValidators: async () => (await import('./validators')).operationContentShareStop,
}

export type ContentShareKeepAliveInput = { meeting_id: string; share: string }

export type ContentShareKeepAliveOutput = boolean

export type ContentShareKeepAliveError = never

const operationContentShareKeepAlive: MutationRef<
  ContentShareKeepAliveInput,
  ContentShareKeepAliveOutput,
  ContentShareKeepAliveError
> = {
  id: 'content_share_keep_alive',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'contentShares.keepAlive',
  method: 'POST',
  path: 'content-shares/keep-alive',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationContentShareKeepAlive,
}

export type ContentShareCurrentOutputContentShare = {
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

export type ContentShareCurrentInput = {
  meeting_id: string
  guest_id?: string
  guest_session_token?: string
}

export type ContentShareCurrentOutput = ContentShareCurrentOutputContentShare | null

export type ContentShareCurrentError = 'PermissionError'

const operationContentShareCurrent: MutationRef<
  ContentShareCurrentInput,
  ContentShareCurrentOutput,
  ContentShareCurrentError
> = {
  id: 'content_share_current',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'contentShares.current',
  method: 'POST',
  path: 'content-shares/current',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationContentShareCurrent,
}

export type DefaultInviteRoomOutputInviteRoom = {
  room: string
  title: string | null
  meeting_url: string
}

export type DefaultInviteRoomInput = Record<string, never>

export type DefaultInviteRoomOutput = {
  room: string | null
  meeting_url: string | null
  rooms: Array<DefaultInviteRoomOutputInviteRoom>
}

export type DefaultInviteRoomError = never

const operationDefaultInviteRoom: QueryRef<
  DefaultInviteRoomInput,
  DefaultInviteRoomOutput,
  DefaultInviteRoomError
> = {
  id: 'default_invite_room',
  owner: 'meet',
  kind: 'query',
  publicName: 'rooms.defaultInvite',
  method: 'GET',
  path: 'rooms/default-invite',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationDefaultInviteRoom,
}

export type SetDefaultInviteRoomInput = { room: string | null }

export type SetDefaultInviteRoomOutput = null

export type SetDefaultInviteRoomError = 'PermissionError'

const operationSetDefaultInviteRoom: MutationRef<
  SetDefaultInviteRoomInput,
  SetDefaultInviteRoomOutput,
  SetDefaultInviteRoomError
> = {
  id: 'set_default_invite_room',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.setDefaultInvite',
  empty: true,
  method: 'POST',
  path: 'rooms/default-invite',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: ['PermissionError'],
  loadValidators: async () => (await import('./validators')).operationSetDefaultInviteRoom,
}

export type MyRoomsOutputMyRoom = {
  name: string
  title: string | null
  meeting_type: 'open' | 'restricted'
  owner: string
  modified: string
  url: string
}

export type MyRoomsInput = Record<string, never>

export type MyRoomsOutput = Array<MyRoomsOutputMyRoom>

export type MyRoomsError = never

const operationMyRooms: QueryRef<MyRoomsInput, MyRoomsOutput, MyRoomsError> = {
  id: 'my_rooms',
  owner: 'meet',
  kind: 'query',
  publicName: 'rooms.mine',
  method: 'GET',
  path: 'rooms/mine',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationMyRooms,
}

export type RoomSearchOutputRoomSummary = { name: string; title: string | null }

export type RoomSearchInput = { q: string }

export type RoomSearchOutput = Array<RoomSearchOutputRoomSummary>

export type RoomSearchError = never

const operationRoomSearch: QueryRef<RoomSearchInput, RoomSearchOutput, RoomSearchError> = {
  id: 'room_search',
  owner: 'meet',
  kind: 'query',
  publicName: 'rooms.search',
  method: 'GET',
  path: 'rooms/search',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRoomSearch,
}

export type MediaRouteInput = { meeting_id: string }

export type MediaRouteOutput = { [key: string]: unknown }

export type MediaRouteError = never

const operationMediaRoute: MutationRef<MediaRouteInput, MediaRouteOutput, MediaRouteError> = {
  id: 'media_route',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'media.route',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.media.route',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationMediaRoute,
}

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

export type MediaEnterError = never

const operationMediaEnter: MutationRef<MediaEnterInput, MediaEnterOutput, MediaEnterError> = {
  id: 'media_enter',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'media.enter',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.media.enter',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationMediaEnter,
}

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

export type MediaRenewError = never

const operationMediaRenew: MutationRef<MediaRenewInput, MediaRenewOutput, MediaRenewError> = {
  id: 'media_renew',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'media.renew',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.media.renew',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationMediaRenew,
}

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

export type MediaStatusError = never

const operationMediaStatus: MutationRef<MediaStatusInput, MediaStatusOutput, MediaStatusError> = {
  id: 'media_status',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'media.status',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.media.status',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationMediaStatus,
}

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

export type MediaLeaveError = never

const operationMediaLeave: MutationRef<MediaLeaveInput, MediaLeaveOutput, MediaLeaveError> = {
  id: 'media_leave',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'media.leave',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.media.leave',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationMediaLeave,
}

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

export type MediaControlError = never

const operationMediaControl: MutationRef<MediaControlInput, MediaControlOutput, MediaControlError> =
  {
    id: 'media_control',
    owner: 'meet',
    kind: 'mutation',
    publicName: 'media.control',
    method: 'POST',
    path: '/api/v2/method/suite.meet.api.media.control',
    prefix: '/api/suite/meet/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: [],
    loadValidators: async () => (await import('./validators')).operationMediaControl,
  }

export type ChatHistoryOutputMessage = {
  messageId: string
  fromName: string
  message: string
  fromUser: string
  timestamp: string
  edited?: boolean
  replyTo?: ChatHistoryOutputQuote
  roomId?: string
  clientId?: string
}

export type ChatHistoryOutputPinnedMessage = {
  messageId: string
  fromName: string
  message: string
  fromUser: string
  timestamp: string
  edited?: boolean
  replyTo?: ChatHistoryOutputQuote
}

export type ChatHistoryOutputPollOption = { id: string; text: string; votes: number }

export type ChatHistoryOutputPollSnapshot = {
  pollId: string
  createdBy: string
  createdByName: string
  question: string
  options: Array<ChatHistoryOutputPollOption>
  isActive: boolean
  createdAt: string
  hasVoted: boolean
}

export type ChatHistoryOutputQuote = { messageId: string; fromName: string; message: string }

export type ChatHistoryOutputReaction = { emoji: string; userIds: Array<string> }

export type ChatHistoryOutputReactionUpdate = {
  messageId: string
  reactions: Array<ChatHistoryOutputReaction>
}

export type ChatHistoryInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
}

export type ChatHistoryOutput = {
  messages: Array<ChatHistoryOutputMessage>
  reactions: Array<ChatHistoryOutputReactionUpdate>
  pinnedId: string | null
  pinnedRetained: boolean
  hostOnlyChat: boolean
  pinned: ChatHistoryOutputPinnedMessage | null
  channel: string
  revision: number
  hands: { [key: string]: string }
  polls: Array<ChatHistoryOutputPollSnapshot>
}

export type ChatHistoryError = never

const operationChatHistory: MutationRef<ChatHistoryInput, ChatHistoryOutput, ChatHistoryError> = {
  id: 'chat_history',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'chat.history',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.chat.history',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationChatHistory,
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

export type ChatSendError = never

const operationChatSend: MutationRef<ChatSendInput, ChatSendOutput, ChatSendError> = {
  id: 'chat_send',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'chat.send',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.chat.send',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationChatSend,
}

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

export type ChatEditError = never

const operationChatEdit: MutationRef<ChatEditInput, ChatEditOutput, ChatEditError> = {
  id: 'chat_edit',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'chat.edit',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.chat.edit',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationChatEdit,
}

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

export type ChatReactError = never

const operationChatReact: MutationRef<ChatReactInput, ChatReactOutput, ChatReactError> = {
  id: 'chat_react',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'chat.react',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.chat.react',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationChatReact,
}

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

export type ChatPinError = never

const operationChatPin: MutationRef<ChatPinInput, ChatPinOutput, ChatPinError> = {
  id: 'chat_pin',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'chat.pin',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.chat.pin',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationChatPin,
}

export type ActivityReactInput = {
  meeting_id: string
  call_id: string
  connection_id: string
  guest_id?: string
  guest_session_token?: string
  emoji: string
}

export type ActivityReactOutput = { ok: boolean }

export type ActivityReactError = never

const operationActivityReact: MutationRef<
  ActivityReactInput,
  ActivityReactOutput,
  ActivityReactError
> = {
  id: 'activity_react',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'activity.react',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.activity.react',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationActivityReact,
}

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

export type ActivityHandError = never

const operationActivityHand: MutationRef<ActivityHandInput, ActivityHandOutput, ActivityHandError> =
  {
    id: 'activity_hand',
    owner: 'meet',
    kind: 'mutation',
    publicName: 'activity.hand',
    method: 'POST',
    path: '/api/v2/method/suite.meet.api.activity.hand',
    prefix: '/api/suite/meet/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: [],
    loadValidators: async () => (await import('./validators')).operationActivityHand,
  }

export type ActivityCreatePollOutputPollOption = { id: string; text: string; votes: number }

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
  options: Array<ActivityCreatePollOutputPollOption>
  isActive: boolean
  createdAt: string
}

export type ActivityCreatePollError = never

const operationActivityCreatePoll: MutationRef<
  ActivityCreatePollInput,
  ActivityCreatePollOutput,
  ActivityCreatePollError
> = {
  id: 'activity_create_poll',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'activity.create_poll',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.activity.create_poll',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationActivityCreatePoll,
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

export type ActivityVoteError = never

const operationActivityVote: MutationRef<ActivityVoteInput, ActivityVoteOutput, ActivityVoteError> =
  {
    id: 'activity_vote',
    owner: 'meet',
    kind: 'mutation',
    publicName: 'activity.vote',
    method: 'POST',
    path: '/api/v2/method/suite.meet.api.activity.vote',
    prefix: '/api/suite/meet/',
    pathParams: [],
    nodeParams: [],
    entity: null,
    errors: [],
    loadValidators: async () => (await import('./validators')).operationActivityVote,
  }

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

export type KeysOfferError = never

const operationKeysOffer: MutationRef<KeysOfferInput, KeysOfferOutput, KeysOfferError> = {
  id: 'keys_offer',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'keys.offer',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.keys.offer',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationKeysOffer,
}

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

export type KeysCommitError = never

const operationKeysCommit: MutationRef<KeysCommitInput, KeysCommitOutput, KeysCommitError> = {
  id: 'keys_commit',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'keys.commit',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.keys.commit',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationKeysCommit,
}

export type KeysChangesOutputKeyEpoch = {
  epoch: number
  commit: string | null
  joined: Array<number>
  welcome?: string
}

export type KeysChangesOutputKeyMember = {
  participant: string
  sender_id: number
  key_package: string
  keyed: boolean
}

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
  epochs: Array<KeysChangesOutputKeyEpoch>
  members: Array<KeysChangesOutputKeyMember>
}

export type KeysChangesError = never

const operationKeysChanges: MutationRef<KeysChangesInput, KeysChangesOutput, KeysChangesError> = {
  id: 'keys_changes',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'keys.changes',
  method: 'POST',
  path: '/api/v2/method/suite.meet.api.keys.changes',
  prefix: '/api/suite/meet/',
  pathParams: [],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationKeysChanges,
}

export type RoomDocumentOutputRoomUser = { user: string }

export type RoomDocumentInput = { name: string }

export type RoomDocumentOutput = {
  name: string
  owner: string
  title: string | null
  co_hosts: Array<RoomDocumentOutputRoomUser>
  allow_guest: boolean | (0 | 1)
  meeting_type: 'open' | 'restricted'
  host_only_chat: boolean | (0 | 1)
  e2ee_enabled: boolean | (0 | 1)
}

export type RoomDocumentError = never

const operationRoomDocument: QueryRef<RoomDocumentInput, RoomDocumentOutput, RoomDocumentError> = {
  id: 'room_document',
  owner: 'meet',
  kind: 'query',
  publicName: 'rooms.get',
  method: 'GET',
  path: '/api/v2/document/Meet Room/{name}',
  prefix: '/api/suite/meet/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRoomDocument,
}

export type ApproveJoinRequestInput = { user_id: string; name: string }

export type ApproveJoinRequestOutput = { meeting_id: string; message: string; user_id?: string }

export type ApproveJoinRequestError = never

const operationApproveJoinRequest: MutationRef<
  ApproveJoinRequestInput,
  ApproveJoinRequestOutput,
  ApproveJoinRequestError
> = {
  id: 'approve_join_request',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.approve',
  method: 'POST',
  path: '/api/v2/document/Meet Room/{name}/method/approve_join_request',
  prefix: '/api/suite/meet/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationApproveJoinRequest,
}

export type ApproveAllJoinRequestsInput = { name: string }

export type ApproveAllJoinRequestsOutput = { meeting_id: string; message: string; user_id?: string }

export type ApproveAllJoinRequestsError = never

const operationApproveAllJoinRequests: MutationRef<
  ApproveAllJoinRequestsInput,
  ApproveAllJoinRequestsOutput,
  ApproveAllJoinRequestsError
> = {
  id: 'approve_all_join_requests',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.approveAll',
  method: 'POST',
  path: '/api/v2/document/Meet Room/{name}/method/approve_all_join_requests',
  prefix: '/api/suite/meet/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationApproveAllJoinRequests,
}

export type RejectJoinRequestInput = { user_id: string; name: string }

export type RejectJoinRequestOutput = { meeting_id: string; message: string; user_id?: string }

export type RejectJoinRequestError = never

const operationRejectJoinRequest: MutationRef<
  RejectJoinRequestInput,
  RejectJoinRequestOutput,
  RejectJoinRequestError
> = {
  id: 'reject_join_request',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.reject',
  method: 'POST',
  path: '/api/v2/document/Meet Room/{name}/method/reject_join_request',
  prefix: '/api/suite/meet/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationRejectJoinRequest,
}

export type GetWaitingRoomDetailsOutputWaitingUser = {
  user_id: string
  full_name: string
  user_name: string
  user_image: string | null
  is_guest: boolean
}

export type GetWaitingRoomDetailsInput = { name: string }

export type GetWaitingRoomDetailsOutput = {
  meeting_id: string
  waiting_users: Array<GetWaitingRoomDetailsOutputWaitingUser>
}

export type GetWaitingRoomDetailsError = never

const operationGetWaitingRoomDetails: QueryRef<
  GetWaitingRoomDetailsInput,
  GetWaitingRoomDetailsOutput,
  GetWaitingRoomDetailsError
> = {
  id: 'get_waiting_room_details',
  owner: 'meet',
  kind: 'query',
  publicName: 'rooms.waiting',
  method: 'POST',
  path: '/api/v2/document/Meet Room/{name}/method/get_waiting_room_details',
  prefix: '/api/suite/meet/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationGetWaitingRoomDetails,
}

export type BanGuestInput = { guest_id: string; name: string }

export type BanGuestOutput = { meeting_id: string; guest_id: string; status: 'banned' }

export type BanGuestError = never

const operationBanGuest: MutationRef<BanGuestInput, BanGuestOutput, BanGuestError> = {
  id: 'ban_guest',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.banGuest',
  method: 'POST',
  path: '/api/v2/document/Meet Room/{name}/method/ban_guest',
  prefix: '/api/suite/meet/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationBanGuest,
}

export type PromoteToCohostInput = { user_id: string; name: string }

export type PromoteToCohostOutput = { meeting_id: string; message: string; user_id?: string }

export type PromoteToCohostError = never

const operationPromoteToCohost: MutationRef<
  PromoteToCohostInput,
  PromoteToCohostOutput,
  PromoteToCohostError
> = {
  id: 'promote_to_cohost',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.promote',
  method: 'POST',
  path: '/api/v2/document/Meet Room/{name}/method/promote_to_cohost',
  prefix: '/api/suite/meet/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationPromoteToCohost,
}

export type EnableE2eeInput = { name: string }

export type EnableE2eeOutput = boolean

export type EnableE2eeError = never

const operationEnableE2ee: MutationRef<EnableE2eeInput, EnableE2eeOutput, EnableE2eeError> = {
  id: 'enable_e2ee',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.enableEncryption',
  method: 'POST',
  path: '/api/v2/document/Meet Room/{name}/method/enable_e2ee',
  prefix: '/api/suite/meet/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationEnableE2ee,
}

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

export type UpdateSettingsError = never

const operationUpdateSettings: MutationRef<
  UpdateSettingsInput,
  UpdateSettingsOutput,
  UpdateSettingsError
> = {
  id: 'update_settings',
  owner: 'meet',
  kind: 'mutation',
  publicName: 'rooms.updateSettings',
  method: 'POST',
  path: '/api/v2/document/Meet Room/{name}/method/update_settings',
  prefix: '/api/suite/meet/',
  pathParams: ['name'],
  nodeParams: [],
  entity: null,
  errors: [],
  loadValidators: async () => (await import('./validators')).operationUpdateSettings,
}

export const api = {
  rooms: {
    create: operationRoomsPost,
    linkAvailability: operationRoomLinkAvailability,
    preview: operationRoomPreview,
    access: operationRoomAccess,
    connect: operationRoomConnection,
    presenceToken: operationRoomPresenceToken,
    join: operationRoomJoin,
    refreshToken: operationRoomToken,
    createLink: operationRoomLink,
    defaultInvite: operationDefaultInviteRoom,
    setDefaultInvite: operationSetDefaultInviteRoom,
    mine: operationMyRooms,
    search: operationRoomSearch,
    get: operationRoomDocument,
    approve: operationApproveJoinRequest,
    approveAll: operationApproveAllJoinRequests,
    reject: operationRejectJoinRequest,
    waiting: operationGetWaitingRoomDetails,
    banGuest: operationBanGuest,
    promote: operationPromoteToCohost,
    enableEncryption: operationEnableE2ee,
    updateSettings: operationUpdateSettings,
  },
  meetings: {
    schedule: operationScheduledMeetingsPost,
    createCalendar: operationCalendarMeeting,
  },
  guests: {
    join: operationGuestRoomJoin,
    connect: operationGuestRoomConnection,
    refreshToken: operationGuestRoomToken,
  },
  devices: {
    register: operationE2eeDevice,
  },
  recordings: {
    get: operationRecordingState,
    preflight: operationRecordingPreflight,
    start: operationRecordingStart,
    stop: operationRecordingStop,
    list: operationRecordingList,
  },
  contentShares: {
    start: operationContentShareStart,
    startNew: operationContentShareStartNew,
    setRole: operationContentShareRole,
    stop: operationContentShareStop,
    keepAlive: operationContentShareKeepAlive,
    current: operationContentShareCurrent,
  },
  media: {
    route: operationMediaRoute,
    enter: operationMediaEnter,
    renew: operationMediaRenew,
    status: operationMediaStatus,
    leave: operationMediaLeave,
    control: operationMediaControl,
  },
  chat: {
    history: operationChatHistory,
    send: operationChatSend,
    edit: operationChatEdit,
    react: operationChatReact,
    pin: operationChatPin,
  },
  activity: {
    react: operationActivityReact,
    hand: operationActivityHand,
    create_poll: operationActivityCreatePoll,
    vote: operationActivityVote,
  },
  keys: {
    offer: operationKeysOffer,
    commit: operationKeysCommit,
    changes: operationKeysChanges,
  },
} as const
