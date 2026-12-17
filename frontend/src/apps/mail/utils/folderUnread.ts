/**
 * The unread count a folder shows, in the sidebar and the tab title. Sent shows none: your own mail
 * is always read, so its count would only repeat the replies the Inbox counts. Snoozed shows none
 * either: its mail is put away until it comes back.
 */
export const shownUnread = (role: string | null | undefined, unread?: number | null): number =>
  role === 'sent' || role === 'snoozed' ? 0 : (unread ?? 0)
