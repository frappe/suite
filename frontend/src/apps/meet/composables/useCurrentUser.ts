import type { ComputedRef } from 'vue'

export interface User {
  user_id?: string
  userId?: string
  name?: string
  full_name?: string
  avatar?: string | null
  is_guest?: boolean
  roles?: string[]
}

export interface CurrentUser {
  currentUser: ComputedRef<User>
}
