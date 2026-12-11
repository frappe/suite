import type { DocumentVersion } from '@/apps/drive/client/session'
import { agentAuthor } from '@/platform/collab/agentMark'

export function versionAuthor(
  version: Pick<DocumentVersion, 'actor' | 'agent' | 'person' | 'deleted_author'>,
): string {
  const person = version.deleted_author ?? (version.person.full_name || version.actor)
  return agentAuthor(person, version.agent)
}
