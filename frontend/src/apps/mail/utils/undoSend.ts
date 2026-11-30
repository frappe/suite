export const UNDO_SEND_PERIODS = [5, 10, 20, 30] as const
const DEFAULT_UNDO_SEND_PERIOD = 5

export const undoSendPeriodOf = (user?: { undo_send_period?: string | null } | null): number => {
  const period = Number(user?.undo_send_period)
  return UNDO_SEND_PERIODS.some((offered) => offered === period) ? period : DEFAULT_UNDO_SEND_PERIOD
}
