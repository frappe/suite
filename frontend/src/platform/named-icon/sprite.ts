import { getCurrentInstance, readonly, ref } from 'vue'

let loading: Promise<void> | undefined
const failed = ref(false)

export const spriteFailed = readonly(failed)

export function useIconSprite(): () => Promise<void> {
  const app = getCurrentInstance()?.appContext.app
  if (!app) throw new Error('useIconSprite() must be called in a component setup')
  return () => {
    loading ??= import('./spritePlugin')
      .then(({ spritePlugin }) => {
        app.use(spritePlugin)
        failed.value = false
      })
      .catch((error: unknown) => {
        loading = undefined
        failed.value = true
        throw error
      })
    return loading
  }
}
