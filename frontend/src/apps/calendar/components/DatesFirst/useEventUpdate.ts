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
import type { RecurrenceRule } from '@/apps/calendar/utils/format'
import { guestPart } from '@/apps/calendar/utils/guestCopy'
import { invitesOthers, notifyUpdateModal } from '@/apps/calendar/utils/notifyActions'
import {
  isFirstOccurrence,
  scopeOptions,
  type RecurringScope,
} from '@/apps/calendar/utils/recurringScope'
import { refusalText } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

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
  duration?: string
  master_duration?: string
  recurrence_rule?: RecurrenceRule | null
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
 * @param guest - Someone else organises the event: only the reader's own settings are written,
 *   to this date or the whole series, and no one is told.
 */
export function useEventUpdate({
  edited,
  fields,
  original,
  extraChange,
  prepare,
  onSaved,
  guest = () => false,
}: {
  edited: EditedEvent
  fields: (scope: RecurringScope) => EventFields
  original: () => EventFields
  extraChange: () => boolean
  prepare: () => Promise<void>
  onSaved: () => void
  guest?: () => boolean
}) {
  const store = userStore()
  const ownPart = (changes: Record<string, unknown>) => (guest() ? guestPart(changes) : changes)
  const patch = computed(() => ownPart(changedFields(fields('series'), original())))
  const dirty = computed(() => Object.keys(patch.value).length > 0 || extraChange())

  const scope = ref<RecurringScope>('series')
  const asDraft = ref(false)
  const askScope = ref(false)
  const askNotify = ref(false)
  const saving = ref<'draft' | 'send' | null>(null)

  const others = (people?: readonly { email?: unknown }[] | null) =>
    invitesOthers(people, store.participantIdentities.data)

  function save(draft: boolean) {
    if (saving.value) return
    asDraft.value = draft
    scope.value = 'series'
    if (edited.recurrence_id && !('recurrence_rule' in patch.value)) askScope.value = true
    else afterScope()
  }
  function pickScope(picked: RecurringScope) {
    scope.value = picked
    askScope.value = false
    afterScope()
  }
  function afterScope() {
    if (guest()) return void submit(false)
    const guests = fields(scope.value).participants
    if (edited.isDraft || asDraft.value) return void submit(!asDraft.value && others(guests))
    if (others(edited.participants) || others(guests)) askNotify.value = true
    else void submit(false)
  }

  const update = useMutation(api.calendar.events.update, { silent: true })
  const updateInstance = useMutation(api.calendar.events.updateInstance, { silent: true })
  const splitSeries = useMutation(api.calendar.events.splitSeries, { silent: true })
  const edit = useMutation(api.calendar.events.edit, { silent: true })

  async function write(sendEmail: boolean) {
    await prepare()
    const account = edited.account
    const series = { master_id: edited.master_id ?? '', recurrence_id: edited.recurrence_id ?? '' }
    if (edited.recurrence_id && scope.value === 'instance')
      return updateInstance.run({
        account,
        ...series,
        patch: instancePatch(ownPart(changedFields(fields('instance'), original())), {
          eventZone: edited.time_zone,
          isAllDay: fields('instance').show_without_time,
        }),
        send_scheduling_messages: sendEmail,
      })
    if (guest()) return edit.run({ account, id: serverEventId(edited) ?? '', ...patch.value })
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
      error: (error: unknown) => refusalText(error, __('Could not save the event')),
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
    }).filter((option) => !guest() || option.value !== 'following'),
    confirmLabel: __('Update'),
    loading: !!saving.value,
  }))
  const NOTIFY_MODAL = notifyUpdateModal()

  return { dirty, saving, save, askScope, pickScope, scopeModal, askNotify, submit, NOTIFY_MODAL }
}
