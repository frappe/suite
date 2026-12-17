export const shownUnread = (role: string | null | undefined, unread?: number | null): number =>
  role === 'sent' || role === 'snoozed' ? 0 : (unread ?? 0)
