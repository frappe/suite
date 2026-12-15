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
  let programmatic: string | null = null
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
      if (sheet !== options.currentSheet.value) {
        programmatic = sheet
        options.switchSheet(sheet)
      }
    },
    { immediate: true },
  )
  watch(options.currentSheet, (sheet, previous) => {
    if (programmatic === sheet) {
      programmatic = null
      return
    }
    programmatic = null
    if (options.followUser() && options.sheetNames.value.includes(previous)) options.unfollow()
  })
}
