import { toast } from 'frappe-ui'
import { computed, ref } from 'vue'

import { api, client } from '@/api'
import { useGuestCopy } from '@/apps/calendar/composables/useGuestCopy'
import { userStore } from '@/apps/calendar/stores/user'
import type { ParticipantIdentity } from '@/apps/calendar/types/doctypes'
import { serverEventId } from '@/apps/calendar/utils/eventIdentity'
import {
  isFirstOccurrence,
  scopeOptions,
  type RecurringScope,
} from '@/apps/calendar/utils/recurringScope'
import { refusalText } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

interface DeletableEvent {
  event_id?: string
  master_id?: string
  recurrence_id?: string | null
  master_start?: string
  organizer?: string
  participants?: { email: string }[]
  account?: string
  isDraft?: boolean
}

/**
 * Deleting an event is the same act wherever it is offered — the detail
 * sidebar's ⋯ menu and the edit modal's — so both read it from here: the same
 * choices for a recurring event, the same cancellation email, the same toasts.
 *
 * @param getEvent - The event to delete. A getter, so the caller can hand over
 *   a prop it destructured, and so the menu follows the selection as it moves;
 *   it may return nothing while none is selected.
 * @param onSent - What the host does once the delete is sent: close itself.
 *   The event has already left the calendar by then, and a failed delete
 *   brings it back with an error toast.
 * @returns `deleteOption` for the host's own dropdown, `isDeleting` for the
 *   trigger's disabled state, the three pieces of the scope question a
 *   recurring event asks first (`showScopeModal`, `deleteScopeModalProps`,
 *   `deleteScope`), and the three of the cancellation-email prompt that follows
 *   it: `showNotifyModal`, `pendingDelete` and `NOTIFY_DELETE_OPTIONS`.
 *
 * The deletes run on the shared client, not in the host's scope: a deleted
 * event leaves the grid at once, which unmounts the host, and a write bound to
 * the host would be cancelled with it.
 */
export function useEventDelete(getEvent: () => DeletableEvent | undefined, onSent: () => void) {
  const store = userStore()
  const { participantIdentities } = store

  const calendarEvent = computed<DeletableEvent>(() => getEvent() ?? {})
  const eventId = computed(() => serverEventId(calendarEvent.value))

  const deleting = ref(0)
  async function send(write: Promise<unknown>) {
    deleting.value += 1
    onSent()
    try {
      await write
    } finally {
      deleting.value -= 1
    }
  }

  function deletionTarget() {
    const event = calendarEvent.value
    const id = eventId.value
    if (!event.account || !id) throw new Error('An event deletion requires an account and event ID')
    return { event, account: event.account, id }
  }

  async function deleteEventInstanceSubmit({ sendEmail }: { sendEmail: boolean }) {
    const { event, account } = deletionTarget()
    if (!event.master_id || !event.recurrence_id)
      throw new Error('An instance deletion requires its series and recurrence ID')
    await send(
      client.mutation(
        api.calendar.events.deleteInstance,
        {
          account,
          master_id: event.master_id,
          recurrence_id: event.recurrence_id,
          send_scheduling_messages: sendEmail,
        },
        { silent: true },
      ),
    )
  }

  async function deleteEventSubmit({ sendEmail }: { sendEmail: boolean }) {
    const { account, id } = deletionTarget()
    await send(
      client.mutation(
        api.calendar.events.delete,
        { account, ids: [id], send_scheduling_messages: sendEmail },
        { silent: true },
      ),
    )
  }

  async function deleteFollowingSubmit({ sendEmail }: { sendEmail: boolean }) {
    const { event, account, id } = deletionTarget()
    if (!event.recurrence_id) throw new Error('Ending a series requires its recurrence ID')
    await send(
      client.mutation(
        api.calendar.events.deleteFollowing,
        {
          account,
          master_id: id,
          recurrence_id: event.recurrence_id,
          send_scheduling_messages: sendEmail,
        },
        { silent: true },
      ),
    )
  }

  const isDeleting = computed(() => deleting.value > 0)

  const isOrganizer = computed(
    () =>
      participantIdentities.data?.some(
        (id: ParticipantIdentity) =>
          id.email === (calendarEvent.value.organizer || '').replace('mailto:', ''),
      ) ?? false,
  )
  const organisedElsewhere = useGuestCopy()
  const removing = computed(() => organisedElsewhere(calendarEvent.value))
  const hasParticipantsOtherThanUser = computed(
    () =>
      calendarEvent.value.participants?.some((p) =>
        participantIdentities.data?.every((i: ParticipantIdentity) => i.email !== p.email),
      ) ?? false,
  )

  const showNotifyModal = ref(false)
  const pendingDelete = ref<((sendEmail: boolean) => void) | null>(null)

  const confirmDelete = (submit: (sendEmail: boolean) => Promise<unknown>, recurring: boolean) => {
    const run = (sendEmail: boolean) => {
      showNotifyModal.value = false
      toast.promise(submit(sendEmail), {
        loading: removing.value
          ? __('Removing from your calendar…')
          : recurring
            ? __('Deleting events…')
            : __('Deleting event…'),
        success: removing.value
          ? __('Removed from your calendar')
          : recurring
            ? __('Events deleted')
            : __('Event deleted'),
        error: (error: unknown) => refusalText(error, __('Could not delete the event')),
      })
    }

    if (isOrganizer.value && hasParticipantsOtherThanUser.value && !calendarEvent.value.isDraft) {
      pendingDelete.value = run
      showNotifyModal.value = true
    } else {
      run(false)
    }
  }

  const handleDeleteEventInstance = () =>
    confirmDelete((sendEmail) => deleteEventInstanceSubmit({ sendEmail }), false)

  const handleDeleteEvent = () =>
    confirmDelete(
      (sendEmail) => deleteEventSubmit({ sendEmail }),
      !!calendarEvent.value.recurrence_id,
    )

  const handleDeleteFollowingEventInstances = () =>
    confirmDelete((sendEmail) => deleteFollowingSubmit({ sendEmail }), true)

  const showScopeModal = ref(false)

  const requestDelete = () => {
    if (calendarEvent.value.recurrence_id) showScopeModal.value = true
    else handleDeleteEvent()
  }

  const deleteScopeModalProps = computed(() => ({
    title: removing.value ? __('Remove repeating event') : __('Delete repeating event'),
    icon: 'lucide-trash-2',
    iconTheme: 'red' as const,
    options: scopeOptions({ isFirst: isFirstOccurrence(calendarEvent.value) }),
    confirmLabel: removing.value ? __('Remove') : __('Delete'),
    theme: 'red' as const,
    loading: isDeleting.value,
  }))

  const deleteScope = (scope: RecurringScope) => {
    showScopeModal.value = false
    if (scope === 'instance') handleDeleteEventInstance()
    else if (scope === 'following') handleDeleteFollowingEventInstances()
    else handleDeleteEvent()
  }

  const deleteOption = computed(() => ({
    label: removing.value ? __('Remove from my calendar') : __('Delete'),
    icon: 'lucide-trash-2',
    theme: 'red' as const,
    onClick: requestDelete,
  }))

  const NOTIFY_DELETE_OPTIONS = {
    title: __('Notify participants'),
    icon: 'lucide-bell',
    message: __('Send a cancellation email to let attendees know this event was deleted?'),
  }

  return {
    deleteOption,
    isDeleting,
    showScopeModal,
    deleteScopeModalProps,
    deleteScope,
    showNotifyModal,
    pendingDelete,
    NOTIFY_DELETE_OPTIONS,
  }
}
