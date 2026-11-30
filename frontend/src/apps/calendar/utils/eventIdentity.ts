export const eventRowId = (event: { name: string }) => event.name

export const serverEventId = (event: { event_id?: string; master_id?: string }) =>
  event.master_id || event.event_id

export interface EventIdentity {
  account?: string
  event_id?: string
  master_id?: string
  recurrence_id?: string | null
}

export const sameEvent = (a?: EventIdentity | null, b?: EventIdentity | null) =>
  !!a &&
  !!b &&
  a.account === b.account &&
  serverEventId(a) === serverEventId(b) &&
  (a.recurrence_id ?? '') === (b.recurrence_id ?? '')
