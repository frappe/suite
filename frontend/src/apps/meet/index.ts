import MeetIcon from '@/apps/meet/AreaIcon.vue'
import { meetPaletteSearch } from '@/apps/meet/paletteSearch'
import type { AreaDefinition } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'

export { default as MeetIcon } from './AreaIcon.vue'
export { default as NewMeetDialog } from './components/NewMeetDialog.vue'
export { default as ScheduleMeetingDialog } from './components/ScheduleMeetingDialog.vue'

export type {
  RoomsPostInput as CreateRoomInput,
  RoomsPostOutput as Room,
  ScheduledMeetingsPostInput as ScheduleMeetingInput,
  ScheduledMeetingsPostOutput as ScheduledMeeting,
} from '@/apps/meet/client/generated'

export const meetArea: AreaDefinition = {
  id: 'meet',
  label: () => __('Meet'),
  icon: MeetIcon,
  to: '/meet',
  requires: ['member'],
  skeleton: { pane: 'page' },
  loadRoutes: () => import('@/apps/meet/routes'),
  paletteSearch: meetPaletteSearch,
}
