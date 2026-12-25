import { getCurrentInstance } from 'vue'

let loading: Promise<void> | undefined

export function useIconSprite(): () => Promise<void> {
  const app = getCurrentInstance()?.appContext.app
  if (!app) throw new Error('useIconSprite() must be called in a component setup')
  return () => {
    loading ??= import('./spritePlugin').then(
      ({ spritePlugin }) => void app.use(spritePlugin),
      (error: unknown) => {
        loading = undefined
        throw error
      },
    )
    return loading
  }
}
