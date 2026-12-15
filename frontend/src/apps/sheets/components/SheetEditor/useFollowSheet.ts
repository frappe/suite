import { watch, type Ref } from 'vue'

interface SheetUser {
  user: string
  sub_sheet: string | null
}

export interface FollowSheetOptions {
  followUser: () => string | null
  users: Readonly<Ref<readonly SheetUser[]>>
  sheetNames: Readonly<Ref<readonly string[]>>
  currentSheet: Readonly<Ref<string>>
  switchSheet: (name: string) => void
  unfollow: () => void
}

export function useFollowSheet(options: FollowSheetOptions): void {
  let followed: string | null = null
  watch(
    () => {
      const user = options.followUser()
      const sheet = user
        ? (options.users.value.find((u) => u.user === user)?.sub_sheet ?? null)
        : null
      return sheet && options.sheetNames.value.includes(sheet) ? sheet : null
    },
    (sheet) => {
      if (!sheet) return
      followed = sheet
      if (sheet !== options.currentSheet.value) options.switchSheet(sheet)
    },
    { immediate: true },
  )
  watch(options.currentSheet, (sheet) => {
    if (options.followUser() && followed && sheet !== followed) options.unfollow()
  })
}
