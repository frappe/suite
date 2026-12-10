import { toast } from 'frappe-ui'
import { computed, ref } from 'vue'

import { api, useMutation } from '@/api'
import { userStore } from '@/apps/calendar/stores/user'
import { serverEventId } from '@/apps/calendar/utils/eventIdentity'
import {
  changedFields,
  instancePatch,
  parseAlert,
  type EventFields,
  type FormParticipant,
  type OpenedOccurrence,
} from '@/apps/calendar/utils/eventWrite'
import {
  isFirstOccurrence,
  scopeOptions,
  type RecurringScope,
} from '@/apps/calendar/utils/recurringScope'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

/** The opened event, as the calendar grid hands it over. */
export interface EditedEvent extends OpenedOccurrence {
  account: string
  uid?: string
  event_id?: string
  master_id?: string
  recurrence_id?: string
  master_start?: string
  isDraft?: boolean
  organizer?: string
  title?: string
  description?: string
  privacy?: string
  free_busy_status?: string
  participants?: FormParticipant[]
  calendars?: { calendar_id: string }[]
  locations?: { _name?: string }[]
  links?: Record<string, unknown>[]
  alerts?: Parameters<typeof parseAlert>[0][]
  use_default_alerts?: number | boolean
  keywords?: string[] | null
}

/**
 * Saving an edit to an existing event: which part of a series it changes, whether the guests
 * hear about it, and which write that takes.
 *
 * @param edited - The event as it was opened.
 * @param fields - The write the form now makes, for a scope.
 * @param original - The write the form made when it opened, so an untouched form changes nothing.
 * @param prepare - Work to finish before the write, such as minting a Meet link.
 * @param onSaved - What the host does once the server confirms.
 */
export function useEventUpdate({
  edited,
  fields,
  original,
  extraChange,
  prepare,
  onSaved,
}: {
  edited: EditedEvent
  fields: (scope: RecurringScope) => EventFields
  original: () => EventFields
  extraChange: () => boolean
  prepare: () => Promise<void>
  onSaved: () => void
}) {
  const store = userStore()
  const patch = computed(() => changedFields(fields('series'), original()))
  const dirty = computed(() => Object.keys(patch.value).length > 0 || extraChange())

  const scope = ref<RecurringScope>('series')
  const asDraft = ref(false)
  const askScope = ref(false)
  const askNotify = ref(false)
  const saving = ref<'draft' | 'send' | null>(null)

  const others = (people?: readonly { [key: string]: unknown }[] | null) =>
    people?.some((person) =>
      (store.participantIdentities.data ?? []).every((own) => own.email !== person.email),
    ) ?? false

  function save(draft: boolean) {
    if (saving.value) return
    asDraft.value = draft
    scope.value = 'series'
    // A new repeat rule rewrites the whole series, so there is nothing to ask.
    if (edited.recurrence_id && !('recurrence_rule' in patch.value)) askScope.value = true
    else afterScope()
  }
  function pickScope(picked: RecurringScope) {
    scope.value = picked
    askScope.value = false
    afterScope()
  }
  function afterScope() {
    const guests = fields(scope.value).participants
    // A draft goes out with its invites, as a new event does; a sent one asks first.
    if (edited.isDraft || asDraft.value) return void submit(!asDraft.value && others(guests))
    if (others(edited.participants) || others(guests)) askNotify.value = true
    else void submit(false)
  }

  const update = useMutation(api.calendar.events.update, { silent: true })
  const updateInstance = useMutation(api.calendar.events.updateInstance, { silent: true })
  const splitSeries = useMutation(api.calendar.events.splitSeries, { silent: true })

  async function write(sendEmail: boolean) {
    await prepare()
    const account = edited.account
    const series = { master_id: edited.master_id ?? '', recurrence_id: edited.recurrence_id ?? '' }
    if (edited.recurrence_id && scope.value === 'instance')
      return updateInstance.run({
        account,
        ...series,
        patch: instancePatch(changedFields(fields('instance'), original()), {
          eventZone: edited.time_zone,
          isAllDay: fields('instance').show_without_time,
        }),
        send_scheduling_messages: sendEmail,
      })
    if (edited.recurrence_id && scope.value === 'following')
      return splitSeries.run({
        account,
        ...series,
        ...fields('following'),
        send_scheduling_messages: sendEmail,
      })
    return update.run({
      account,
      id: serverEventId(edited) ?? '',
      uid: edited.uid,
      ...fields(scope.value),
      draft: asDraft.value,
      send_scheduling_messages: sendEmail,
    })
  }

  async function submit(sendEmail: boolean) {
    askNotify.value = false
    saving.value = asDraft.value ? 'draft' : 'send'
    const sending = write(sendEmail)
    toast.promise(sending, {
      loading: asDraft.value
        ? __('Saving draft…')
        : edited.isDraft
          ? __('Sending event…')
          : __('Updating event…'),
      success: asDraft.value
        ? __('Draft saved')
        : edited.isDraft
          ? __('Event sent')
          : __('Event updated'),
      error: (error: unknown) =>
        (error instanceof TransportError && error.type !== 'NetworkError'
          ? __(error.message)
          : null) || __('Could not save the event'),
    })
    const done = await sending.then(
      () => true,
      () => false,
    )
    saving.value = null
    if (done) onSaved()
  }

  const scopeModal = computed(() => ({
    title: __('Update repeating event'),
    options: scopeOptions({
      isFirst: isFirstOccurrence(edited),
      unavailable: 'calendar_ids' in patch.value ? ['instance'] : [],
    }),
    confirmLabel: __('Update'),
    loading: !!saving.value,
  }))
  const NOTIFY_MODAL = {
    title: __('Notify participants'),
    icon: 'lucide-bell',
    message: __('Send an email to let attendees know this event has been updated?'),
  }

  return { dirty, saving, save, askScope, pickScope, scopeModal, askNotify, submit, NOTIFY_MODAL }
}
