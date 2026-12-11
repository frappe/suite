import { computed, inject, reactive, watch, type InjectionKey } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import { type DayRange } from '@/apps/calendar/utils/dayRange'

/**
 * A leave application for the picked days, read from and sent to Frappe HR on the person's
 * connected site: the leave types they hold with their balances, the approvers HR offers them,
 * and the days HR counts. Call it in a component's setup.
 * @param range the picked days, or null while the form is closed
 */
export function useLeaveApplication(range: () => DayRange | null) {
  const fields = reactive({
    leaveType: '',
    halfDay: false,
    halfDayDate: '',
    reason: '',
    approver: '',
  })

  const form = useQuery(api.calendar.frappeAccount.leaveForm, () => {
    const picked = range()
    return picked ? { on: picked.first } : false
  })

  watch(
    () => form.data?.leave_types,
    (types) => {
      if (!types?.length) return
      if (!types.some((type) => type.name === fields.leaveType)) fields.leaveType = types[0].name
    },
    { immediate: true },
  )

  // Starts on the approver HR names, and goes back to them if the one picked is no longer offered.
  watch(
    () => form.data,
    (data) => {
      if (!data) return
      if (!data.approvers.some((approver) => approver.email === fields.approver))
        fields.approver = data.approver?.email ?? data.approvers[0]?.email ?? ''
    },
    { immediate: true },
  )

  const halfDayDate = computed(() => {
    const picked = range()
    if (!fields.halfDay || !picked) return ''
    const inRange = fields.halfDayDate >= picked.first && fields.halfDayDate <= picked.last
    return inRange ? fields.halfDayDate : picked.first
  })

  const days = useQuery(api.calendar.frappeAccount.leaveDays, () => {
    const picked = range()
    if (!picked || !fields.leaveType) return false
    return {
      leave_type: fields.leaveType,
      from: picked.first,
      to: picked.last,
      ...(halfDayDate.value && { half_day_date: halfDayDate.value }),
    }
  })

  const leaveType = computed(() =>
    form.data?.leave_types.find((type) => type.name === fields.leaveType),
  )
  const counting = computed(() => days.data?.days ?? null)
  const balanceLeft = computed(() => {
    const balance = leaveType.value?.balance
    if (balance === null || balance === undefined || counting.value === null) return null
    return balance - counting.value
  })
  const apply = useMutation(api.calendar.frappeAccount.applyLeave, { silent: true })
  const submit = () => {
    const picked = range()
    if (!picked) return Promise.reject(new Error('No days picked'))
    return apply.run({
      leave_type: fields.leaveType,
      from_date: picked.first,
      to_date: picked.last,
      half_day_date: halfDayDate.value || null,
      reason: fields.reason.trim(),
      approver: fields.approver || null,
    })
  }

  return {
    fields,
    form,
    days: counting,
    balanceLeft,
    halfDayDate,
    apply,
    submit,
  }
}

export type LeaveApplication = ReturnType<typeof useLeaveApplication>

/** The application the Dates first form holds, for the leave fields it shows. */
export const LEAVE_APPLICATION: InjectionKey<LeaveApplication> = Symbol('leave application')

/** The leave application of the form this is in. Call it in a component's setup. */
export function useFormLeaveApplication(): LeaveApplication {
  const leave = inject(LEAVE_APPLICATION)
  if (!leave)
    throw new Error('useFormLeaveApplication() must be called inside the Dates first form')
  return leave
}
