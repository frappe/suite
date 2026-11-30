import { createGuestCommentName, type GuestCommentName } from '@/apps/drive/client/guestName'
import { driveLinks } from '@/apps/drive/client/links'
import { useSession } from '@/platform/session'

export function useDriveGuestName(): GuestCommentName {
  return createGuestCommentName(driveLinks, useSession())
}
