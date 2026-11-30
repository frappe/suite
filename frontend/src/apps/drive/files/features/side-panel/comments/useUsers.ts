import { shallowRef, type ShallowRef } from 'vue'

import { createPeople, people as shared } from '@/platform/collab/names'
import { useSession } from '@/platform/session'

import { searchUsers, type MentionUser } from './people'

const SEARCH_DELAY_MS = 250

type Search = (query: string, node?: string | null) => Promise<MentionUser[]>

interface MenuState {
  users: ShallowRef<MentionUser[]>
  answeredQuery: ShallowRef<string | null>
  firstPage: MentionUser[]
  latest: number
  node: string | null
}

async function runMenuSearch(
  menu: MenuState,
  search: Search,
  remember: (people: MentionUser[]) => void,
  query: string,
) {
  const id = ++menu.latest
  const found = await search(query, menu.node).catch(() => null)
  const isFound = found !== null
  if (id !== menu.latest) {
    return isFound
  }

  menu.users.value = found ?? []
  menu.answeredQuery.value = query
  if (found) {
    remember(found)
    if (!query.trim()) {
      menu.firstPage = found
    }
  }

  return isFound
}

function showMenuFirstPage(menu: MenuState) {
  if (!menu.firstPage.length) {
    return false
  }

  menu.latest++
  menu.users.value = menu.firstPage
  menu.answeredQuery.value = ''
  return true
}

function rankMenuFor(menu: MenuState, node: string) {
  if (node === menu.node) {
    return false
  }

  menu.node = node
  menu.latest++
  menu.firstPage = []
  menu.users.value = []
  menu.answeredQuery.value = null
  return true
}

function createMenu(search: Search, remember: (people: MentionUser[]) => void) {
  const menu: MenuState = {
    users: shallowRef<MentionUser[]>([]),
    answeredQuery: shallowRef<string | null>(null),
    firstPage: [],
    latest: 0,
    node: null,
  }

  return {
    users: menu.users,
    answeredQuery: menu.answeredQuery,
    run: (query: string) => runMenuSearch(menu, search, remember, query),
    showFirstPage: () => showMenuFirstPage(menu),
    rankFor: (node: string) => rankMenuFor(menu, node),
  }
}

function createMentionSearch(menu: ReturnType<typeof createMenu>) {
  let lastQuery: string | null = ''
  let timer: ReturnType<typeof setTimeout> | undefined

  async function ask(query: string) {
    const isFound = await menu.run(query)
    if (!isFound && lastQuery === query) {
      lastQuery = null
    }
  }

  function searchMentions(query: string): void {
    if (query === lastQuery) {
      return
    }

    lastQuery = query
    clearTimeout(timer)
    if (!query.trim() && menu.showFirstPage()) {
      return
    }

    timer = setTimeout(() => void ask(query), SEARCH_DELAY_MS)
  }

  function forget() {
    lastQuery = ''
    clearTimeout(timer)
  }

  return { ask, searchMentions, forget }
}

export function createUsers(search: Search = searchUsers, directory = createPeople(search)) {
  const menu = createMenu(search, directory.remember)
  const mentionSearch = createMentionSearch(menu)
  let isStarted = false

  function start() {
    if (!isStarted) {
      isStarted = true
      void mentionSearch.ask('')
    }
  }

  function rankFor(node: string) {
    if (menu.rankFor(node)) {
      mentionSearch.forget()
      isStarted = false
    }
  }

  return {
    ...directory,
    users: menu.users,
    answeredQuery: menu.answeredQuery,
    searchMentions: mentionSearch.searchMentions,
    start,
    rankFor,
  }
}

const people = createUsers(searchUsers, shared)

export const { searchMentions, lookUp, fullName } = people

export function rankMentionsFor(node: string): void {
  people.rankFor(node)
  if (useSession().user.value) {
    people.start()
  }
}

export function useUsers() {
  return { users: people.users, answeredQuery: people.answeredQuery, getUser: people.getUser }
}
