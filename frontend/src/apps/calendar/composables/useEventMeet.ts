import { computed, ref, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import { getMeetUrl } from '@/apps/calendar/utils'
import type { MeetChoice } from '@/apps/calendar/utils/newEventDraft'

export function useEventMeet({
  account,
  title,
  remembered = () => true,
  initial,
  invited,
}: {
  account: () => string
  title: () => string
  remembered?: () => boolean
  initial?: MeetChoice
  invited?: () => boolean
}) {
  const defaultInvite = useQuery(api.meet.rooms.defaultInvite, () => (remembered() ? {} : false))
  const rememberRoom = useMutation(api.meet.rooms.setDefaultInvite)
  const createMeetLink = useMutation(api.meet.rooms.createLink, { silent: true })

  const meetLink = ref<string | null | undefined>(initial?.link)
  const addMeetLink = ref(initial?.mint ?? false)
  const minted = ref<string | null>(null)
  const mintMeetLink = async () => {
    if (!addMeetLink.value || minted.value) return
    minted.value = (
      await createMeetLink.run({ account: account(), title: title().trim() })
    ).meeting_url
  }

  const meetHref = computed(
    () => (meetLink.value === undefined ? defaultInvite.data?.meeting_url : meetLink.value) || '',
  )
  const meetUrl = computed(() => getMeetUrl(meetHref.value) || meetHref.value)
  const meetOn = computed(() => !!meetUrl.value || addMeetLink.value)

  const turn = (on: boolean) => {
    addMeetLink.value = false
    meetLink.value = on ? defaultInvite.data?.meeting_url || null : null
    if (on && !meetLink.value) addMeetLink.value = true
  }

  let chosen = false
  let followed = false
  const setMeet = (on: boolean) => {
    chosen = true
    turn(on)
  }
  if (invited)
    watch(invited, (has) => {
      if (chosen) return
      if (has && !meetOn.value) {
        turn(true)
        followed = true
      } else if (!has && followed) {
        turn(false)
        followed = false
      }
    })

  const pickRoom = (url: string | null) => {
    chosen = true
    if (url === null) {
      meetLink.value = null
      addMeetLink.value = true
      void rememberRoom.run({ room: null }).catch(() => {})
      return
    }
    const room = defaultInvite.data?.rooms.find((option) => option.meeting_url === url)
    meetLink.value = url
    addMeetLink.value = false
    if (room) void rememberRoom.run({ room: room.room }).catch(() => {})
  }

  const newEventLink = () => (addMeetLink.value ? (minted.value ?? '') : meetHref.value)
  const choice = (): MeetChoice => ({ link: meetLink.value, mint: addMeetLink.value })

  return {
    rooms: computed(() => defaultInvite.data?.rooms ?? []),
    meetLink,
    addMeetLink,
    minted,
    mintMeetLink,
    meetUrl,
    meetOn,
    setMeet,
    pickRoom,
    newEventLink,
    choice,
  }
}
