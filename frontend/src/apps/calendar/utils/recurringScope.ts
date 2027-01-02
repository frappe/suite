export type RecurringScope = 'instance' | 'following' | 'series'

export interface RecurringScopeOption {
  value: RecurringScope
  label: string
  disabled?: boolean
}

const scopeLabels = (): Record<RecurringScope, string> => ({
  instance: __('This event only'),
  following: __('This and following events'),
  series: __('All events in the series'),
})

export const isFirstOccurrence = (event?: {
  recurrence_id?: string | null
  master_start?: string
}): boolean => !!event?.recurrence_id && event.recurrence_id === event.master_start

/**
 * The answers a recurring action offers this occurrence.
 *
 * Not every answer reaches the server yet, and the ones that don't are shown greyed out
 * rather than left out: the question has three answers whatever we can currently carry, and
 * a list that quietly changes length between actions reads as a different question.
 *
 * @param unavailable - Answers this action cannot carry yet.
 * @param isFirst - Whether this is the series' first occurrence, where "this and following"
 *   is the same answer as "all events" and is left out rather than greyed out.
 */
export const scopeOptions = ({
  unavailable = [],
  isFirst = false,
}: { unavailable?: RecurringScope[]; isFirst?: boolean } = {}): RecurringScopeOption[] =>
  (['instance', 'following', 'series'] as const).flatMap((value) =>
    !(isFirst && value === 'following')
      ? [
          {
            value: value,
            label: scopeLabels()[value],
            disabled: unavailable.includes(value),
          },
        ]
      : [],
  )
