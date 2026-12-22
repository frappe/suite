import type { MentionSuggestionItem } from 'frappe-ui/editor'

import { api, client } from '@/api'
import { documentCredentials } from '@/apps/drive/client/session'
import type { PeopleLookupOutputPersonUser } from '@/platform/transport/generated'

export interface MentionUser extends MentionSuggestionItem {
  name: string
  email: string
  full_name: string
  user_image: string | null
  value: string
  label: string
  has_access?: boolean
  is_blocked?: boolean
  is_guest?: boolean
}

function mentionUser(person: PeopleLookupOutputPersonUser): MentionUser {
  return {
    name: person.name,
    email: person.email,
    full_name: person.full_name ?? '',
    user_image: person.user_image,
    value: person.email,
    label: (person.full_name || person.email).trimEnd(),
    ...(person.has_access !== undefined && { has_access: person.has_access }),
    ...(person.is_blocked && { is_blocked: true }),
    ...(person.is_guest && { is_guest: true }),
  }
}

export async function searchUsers(query: string, node?: string | null): Promise<MentionUser[]> {
  const q = query.trim()
  const page = await client.query(
    api.suite.people.list,
    { ...(q && { q }), ...(node && { node }) },
    { context: node ? documentCredentials(node).context : undefined },
  )
  return page.rows.flatMap((row) => (row.kind === 'user' ? [mentionUser(row)] : []))
}

export async function peopleWithoutAccess(
  node: string,
  users: readonly string[],
): Promise<MentionUser[]> {
  const found = await client
    .query(
      api.suite.people.lookup,
      { node, users: [...users] },
      { context: documentCredentials(node).context },
    )
    .catch(() => [])
  return found.filter((person) => person.has_access === false).map(mentionUser)
}
