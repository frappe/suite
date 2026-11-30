import type { DocumentVersion } from '@/apps/drive/client/session'

export function versionAuthor(
  version: Pick<DocumentVersion, 'actor' | 'person' | 'deleted_author'>,
): string {
  return version.deleted_author ?? (version.person.full_name || version.actor)
}
