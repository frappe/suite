import { computed, inject, reactive, shallowRef, watch, type InjectionKey } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import dayjs from '@/apps/calendar/utils/dayjs'
import { type DayRange } from '@/apps/calendar/utils/dayRange'
import { leaveDayCount } from '@/apps/calendar/utils/leaveDays'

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
    return picked ? { on: balanceDate(picked.first) } : false
  })
  const formData = kept(() => form.data)

  watch(
    () => formData.value?.leave_types,
    (types) => {
      if (!types?.length) return
      if (!types.some((type) => type.name === fields.leaveType)) fields.leaveType = types[0].name
    },
    { immediate: true },
  )

  watch(
    () => formData.value,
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

  const leaveType = computed(() =>
    formData.value?.leave_types.find((type) => type.name === fields.leaveType),
  )

  const daysOff = useQuery(api.calendar.frappeAccount.leaveDaysOff, () => {
    const picked = range()
    return picked ? { year: picked.first.slice(0, 4) } : false
  })
  const offSet = computed(() => new Set(daysOff.data?.days_off ?? []))
  const counted = computed(() => {
    const picked = range()
    const countsHolidays = leaveType.value?.counts_holidays
    if (!picked || !daysOff.data?.days_off || countsHolidays == null) return undefined
    if (picked.first.slice(0, 4) !== picked.last.slice(0, 4)) return undefined
    return leaveDayCount(picked, offSet.value, countsHolidays, halfDayDate.value)
  })

  const days = useQuery(api.calendar.frappeAccount.leaveDays, () => {
    const picked = range()
    if (!picked || !fields.leaveType || counted.value !== undefined) return false
    return {
      leave_type: fields.leaveType,
      from: picked.first,
      to: picked.last,
      ...(halfDayDate.value && { half_day_date: halfDayDate.value }),
    }
  })

  const asked = kept(() => days.data?.days)
  const counting = computed(() => counted.value ?? asked.value)
  const countReady = computed(() => counted.value !== undefined || days.data !== undefined)
  const balanceLeft = computed(() => {
    const balance = leaveType.value?.balance
    if (balance === null || balance === undefined || counting.value === undefined) return null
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
    formData,
    days: counting,
    counted: countReady,
    balanceLeft,
    halfDayDate,
    apply,
    submit,
  }
}

function balanceDate(first: string) {
  const today = dayjs().format('YYYY-MM-DD')
  const year = first.slice(0, 4)
  if (year === today.slice(0, 4)) return today
  return year > today ? `${year}-01-01` : `${year}-12-31`
}

function kept<T>(read: () => T | undefined) {
  const last = shallowRef<T>()
  watch(read, (value) => value !== undefined && (last.value = value), { immediate: true })
  return computed(() => read() ?? last.value)
}

export type LeaveApplication = ReturnType<typeof useLeaveApplication>

export const LEAVE_APPLICATION: InjectionKey<LeaveApplication> = Symbol('leave application')

export function useFormLeaveApplication(): LeaveApplication {
  const leave = inject(LEAVE_APPLICATION)
  if (!leave)
    throw new Error('useFormLeaveApplication() must be called inside the Dates first form')
  return leave
}
