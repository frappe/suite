import { shallowRef } from 'vue'

import { api, client } from '@/api'
import { translate as __ } from '@/platform/translation'

export interface Person {
  name: string
  email: string
  full_name: string
  user_image: string | null
}

type FindPerson = (user: string) => Promise<Person[]>

const READABLE_IDS = new Set(['Administrator', 'Guest'])

export function createPeople(find: FindPerson) {
  const known = new Map<string, Person>()
  const version = shallowRef(0)
  const lookups = new Map<string, Promise<void>>()
  const settled = new Set<string>()

  function remember(people: Person[]) {
    for (const person of people) {
      known.set(person.name, person)
    }

    version.value++
  }

  function getUser(name: string) {
    void version.value
    return known.get(name)
  }

  async function fetchPerson(user: string) {
    const found = await find(user).catch(() => null)
    settled.add(user)
    remember(found ?? [])
  }

  function lookUp(user: string): Promise<void> {
    let lookup = lookups.get(user)
    if (!lookup) {
      lookup = fetchPerson(user)
      lookups.set(user, lookup)
    }

    return lookup
  }

  /** Nothing while the user's lookup is on its way; "Unknown" once it has answered without them. */
  function fullName(user: string): string {
    const found = getUser(user)
    if (!found) {
      void lookUp(user)
    }

    if (found?.full_name) return found.full_name
    if (READABLE_IDS.has(user)) return user
    return found || settled.has(user) ? __('Unknown') : ''
  }

  return { remember, getUser, lookUp, fullName }
}

async function findPerson(user: string): Promise<Person[]> {
  const page = await client.query(api.suite.people.list, { q: user.trim() })
  return page.rows.flatMap((row) =>
    row.kind === 'user'
      ? [
          {
            name: row.name,
            email: row.email,
            full_name: row.full_name ?? '',
            user_image: row.user_image,
          },
        ]
      : [],
  )
}

export const people = createPeople(findPerson)
export const { fullName, lookUp, getUser } = people
